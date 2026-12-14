import WorkflowTemplate from "../../models/documents/workflowTemplate.model";
import WorkflowInstance from "../../models/documents/workflowInstance.model";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import { Role } from "../../models/rbac/role.model";
import ApiError from "../../shared/errors/ApiError";
import {
  startAssetMaintenanceService,
  resolveAssetMaintenanceService,
} from "../assets/assetDevice/assetMaintenance.service";
import type { RepairOutcome } from "../assets/assetDevice/assetMaintenance.service";
import {
  NotificationPriority,
  NotificationResourceType,
  NotificationType,
} from "../../models/notifications/notification.model";
import {
  createNotification,
  notifyUsersByRoleName,
} from "../notifications/notification.service";
import { withTransaction } from "../../shared/utils/withTransaction";
import { canViewAcrossDepartments, isSameDepartment, stepNotifyArgs } from "./documents.scope";
import { logger } from "../../shared/logger/logger";

/**
 * ✅ KHÔI PHỤC TRANSACTION (MongoDB đã chuyển sang replica set — xem
 * `withTransaction.ts`). Các chuỗi ghi nhiều collection (WorkflowInstance +
 * Document) bên dưới được bọc lại `withTransaction(...)`.
 *
 * ĐÁNH ĐỔI ĐÃ ĐƯỢC GIẢI QUYẾT (trước đây, khi còn standalone không có
 * transaction): nếu write thứ 2 (update Document) thất bại SAU KHI write
 * thứ 1 (tạo WorkflowInstance / save WorkflowInstance) đã thành công, 2
 * collection sẽ LỆCH TRẠNG THÁI VĨNH VIỄN — không có rollback tự động. Nay
 * cả 2 write cùng nằm trong 1 transaction nên sẽ cùng rollback nếu 1 trong
 * 2 lỗi.
 *
 * Toàn bộ logic nghiệp vụ khác (validate role, chặn thao tác trên workflow
 * đã kết thúc, check step tồn tại...) giữ NGUYÊN 100%, không đổi gì — chỉ
 * thêm session vào các write, và các side-effect (notification, đồng bộ
 * Asset) vẫn nằm NGOÀI transaction như thiết kế gốc.
 */

/**
 * ⚠️ GIAI ĐOẠN 3 (RBAC theo chức danh thật) — validate `steps[].role` khớp
 * với 1 Role THẬT SỰ TỒN TẠI trong collection `roles`, trước khi cho tạo
 * template. Trước đây (ghi chú ở `workflow.dto.ts`) field này chỉ được
 * validate SHAPE (là string không rỗng) ở tầng DTO — một template với
 * `role: "TRUONG_KHAO"` (gõ nhầm) vẫn được tạo thành công, và lỗi chỉ lộ ra
 * SAU KHI submit workflow: không user nào có role khớp để duyệt được bước
 * đó, document bị "kẹt" vĩnh viễn ở bước đó mà không ai nhận ra ngay.
 *
 * Kiểm tra ở đây (Business Logic layer), KHÔNG phải ở DTO — vì DTO
 * (Zod, chạy trước khi vào service) không có quyền truy cập DB, trong khi
 * việc "role này có tồn tại trong Role collection không" là 1 câu hỏi cần
 * query DB, đúng trách nhiệm của service layer.
 */
export const createWorkflowTemplate = async (data: any) => {
  const roleNamesInSteps: string[] = Array.isArray(data?.steps)
    ? Array.from(
        new Set(
          data.steps
            .map((s: any) => s?.role)
            .filter((r: unknown): r is string => typeof r === "string" && r.length > 0),
        ),
      )
    : [];

  if (roleNamesInSteps.length > 0) {
    const existingRoles = await Role.find({
      name: { $in: roleNamesInSteps },
    }).select("name");
    const existingRoleNames = new Set(existingRoles.map((r) => r.name));

    const invalidRoleNames = roleNamesInSteps.filter(
      (name) => !existingRoleNames.has(name),
    );

    if (invalidRoleNames.length > 0) {
      throw ApiError.badRequest(
        `Role không tồn tại trong hệ thống: ${invalidRoleNames.join(", ")}. ` +
          `Mỗi bước duyệt (steps[].role) phải khớp với 1 Role thật đã được tạo qua RBAC ` +
          `(kiểm tra lại chính tả, hoặc tạo Role đó trước qua /api/rbac/roles).`,
      );
    }
  }

  return await WorkflowTemplate.create(data);
};

/**
 * 📌 GET ALL TEMPLATES (đọc-only) — FE-04 (Documents Core UI): trước đây
 * `createWorkflowTemplate` là hàm DUY NHẤT thao tác với `WorkflowTemplate`,
 * không có cách nào liệt kê lại các template đã tạo (không seed script,
 * không endpoint GET) — chặn thẳng màn hình "Submit vào workflow" (cần
 * chọn `templateId`, xem `SubmitWorkflowDTO`) vì không có dữ liệu để hiển
 * thị dropdown. Bổ sung THUẦN ĐỌC, không đổi hành vi `createWorkflowTemplate`
 * hay bất kỳ hàm nào khác trong file này. Chỉ trả template còn active —
 * template đã tắt (`isActive:false`) không nên hiển thị cho người dùng chọn
 * để submit workflow mới (không ảnh hưởng workflow đã submit trước đó bằng
 * template này, vì `WorkflowInstance` đã copy nguyên `steps[]` tại thời
 * điểm submit — xem `submitWorkflow` bên dưới).
 */
export const getAllWorkflowTemplatesService = async () => {
  return await WorkflowTemplate.find({ isActive: true })
    .select("name steps isActive createdAt")
    .sort({ name: 1 });
};

/**
 * 🔗 GIAI ĐOẠN 3 (module Asset) — gọi khi 1 Document duyệt xong TOÀN BỘ
 * workflow (`workflowStatus: "approved"`). Chỉ 2 subType liên quan tới
 * Asset mới cần xử lý:
 *
 *   - `PROPOSE_REPAIR` → asset (theo `document.relatedAsset`) chuyển sang
 *     `UNDER_MAINTENANCE`.
 *   - `CHECK_DAMAGE`   → tìm document `PROPOSE_REPAIR` gốc qua
 *     `document.referenceTo`, lấy `relatedAsset` của nó, rồi dựa vào
 *     `document.meta.repairResult` ("REPAIRED" | "UNREPAIRABLE") để đưa
 *     asset quay lại `IN_USE` hoặc chuyển sang `DISPOSED`.
 *
 * 🔧 DEV-005/IMP-005 (C-02=RV05-01=ARCH-12, xác nhận nghiệp vụ với chủ dự
 * án 2026-09-01, sau 1 lần xác nhận SAI đã revert): nhánh này trước đây bắt
 * theo `CONFIRM_STATUS`, nhưng theo `documentRules.ts` (business rule ĐÚNG,
 * KHÔNG đổi) `CONFIRM_STATUS` chỉ tham chiếu được `PROPOSE_INK` — không
 * liên quan gì tới `PROPOSE_REPAIR`/`Asset.status`. `CHECK_DAMAGE` mới là
 * REPORT đúng rule tham chiếu `PROPOSE_REPAIR` (`documentRules.ts:16-20`),
 * nên đây mới là subType thực sự đóng luồng sửa chữa. Đã đổi điều kiện
 * (KHÔNG đổi logic bên trong — cùng field `meta.repairResult`, cùng
 * `resolveAssetMaintenanceService`).
 *
 * CHỦ Ý bọc try/catch, KHÔNG throw ra ngoài: Document/Workflow là nghiệp
 * vụ CHÍNH của hệ thống, Asset chỉ là module MỞ RỘNG — nếu đồng bộ Asset
 * thất bại (VD: asset đã bị xoá, sai trạng thái do ai đó thao tác thủ
 * công song song), TUYỆT ĐỐI không được làm hỏng/rollback việc duyệt
 * document (hành động nghiệp vụ chính đã hợp lệ và nên được giữ nguyên).
 * Lỗi chỉ log lại để admin biết cần đối chiếu/xử lý tay.
 *
 * ⚠️ Với transaction đã khôi phục ở `approveStep`: hàm này CHỦ Ý được gọi
 * NGOÀI transaction đó (SAU KHI đã commit xong) — xem chi tiết ở
 * `approveStep` bên dưới, đúng theo mục 3 của tài liệu phân tích.
 */
const syncAssetOnDocumentApproved = async (document: any, actorUserId: any) => {
  try {
    if (document.subType === DocumentSubType.PROPOSE_REPAIR) {
      if (!document.relatedAsset) return; // document cũ tạo trước Giai đoạn 3, không có asset liên kết

      await startAssetMaintenanceService(document.relatedAsset, actorUserId);
      return;
    }

    if (document.subType === DocumentSubType.CHECK_DAMAGE) {
      const proposalId = document.referenceTo?.[0];
      if (!proposalId) return;

      const proposalDoc = await Document.findOne({
        _id: proposalId,
        subType: DocumentSubType.PROPOSE_REPAIR,
      });
      if (!proposalDoc?.relatedAsset) return;

      // Quy ước `meta.repairResult` (xem `document.model.ts` — `meta` là
      // Mixed nên không ràng buộc được ở tầng schema): "UNREPAIRABLE" thì
      // thanh lý, còn lại (kể cả thiếu field) mặc định coi là sửa xong —
      // an toàn hơn cho nghiệp vụ (asset quay lại phục vụ thay vì bị thanh
      // lý nhầm chỉ vì thiếu 1 field không bắt buộc).
      const outcome: RepairOutcome =
        document.meta?.repairResult === "UNREPAIRABLE"
          ? "UNREPAIRABLE"
          : "REPAIRED";

      await resolveAssetMaintenanceService(
        proposalDoc.relatedAsset,
        outcome,
        actorUserId,
      );
    }
  } catch (err) {
    logger.error(
      `[Asset Sync] Lỗi đồng bộ trạng thái Asset khi duyệt Document "${document._id}" (subType=${document.subType}):`,
      err,
    );
  }
};

/* =====================================================================
   DEV-142 (2026-12-10, user chốt) — BIÊN BẢN TỰ ĐỘNG GỬI DUYỆT theo giấy đề xuất

   Quy tắc đã chốt với user:
     1. Biên bản (REPORT) tự gửi duyệt, đi theo ĐÚNG quy trình (template) của giấy đề xuất mà nó tham chiếu:
          - biên bản được LƯU khi giấy đề xuất đã/đang có quy trình  → tự gửi ngay;
          - giấy đề xuất được GỬI DUYỆT (kể cả gửi lại)               → mọi biên bản đang hoạt động của nó tự gửi theo.
     2. Biên bản chỉ được DUYỆT sau khi giấy đề xuất duyệt xong (`approved`/`completed`). Lý do không phải thủ tục mà là dữ
        liệu: duyệt CHECK_DAMAGE đóng luồng sửa chữa (`syncAssetOnDocumentApproved` → resolveAssetMaintenance, đòi tài sản
        đang UNDER_MAINTENANCE). Duyệt biên bản TRƯỚC giấy đề xuất thì bước đó lỗi (bị nuốt, chỉ log), rồi giấy đề xuất duyệt
        xong lại đưa tài sản vào UNDER_MAINTENANCE và KHÔNG còn gì đóng nó → tài sản kẹt vĩnh viễn.
     3. Giấy đề xuất bị TỪ CHỐI / HUỶ → quy trình của các biên bản đã gửi tự huỷ (giữ nguyên nội dung biên bản); giấy đề
        xuất gửi lại thì biên bản tự gửi lại.
   Tự gửi KHÔNG phải đường vòng quyền: tạo biên bản chỉ tự gửi nếu người tạo có WORKFLOW_SUBMIT (controller truyền cờ),
   còn nhánh "giấy đề xuất được gửi" luôn chạy dưới quyền của chính người vừa gửi (đã qua WORKFLOW_SUBMIT + kiểm khoa).
===================================================================== */

/** Giấy đề xuất ở các trạng thái này thì biên bản của nó được phép duyệt. */
const PROPOSAL_DONE_STATUSES: Array<"approved" | "completed"> = ["approved", "completed"];

/**
 * DEV-149 (L2-01, user chốt 2026-12-13): bước đặt `sameDepartment` chỉ người CÙNG khoa/phòng với tài liệu mới duyệt/từ chối
 * được (ADMIN vẫn duyệt thay). Thiếu khoa ở một trong hai bên → từ chối (fail-closed, như `canUpdateInDepartment`).
 */
const assertSameDepartmentStep = async (
  wf: any,
  step: any,
  caller: { isAdmin: boolean; callerDepartment?: any },
  verb: string,
) => {
  if (!step?.sameDepartment || caller.isAdmin) return;
  const doc: any = await Document.findById(wf.documentId, "department");
  if (!isSameDepartment(doc?.department, caller.callerDepartment)) {
    throw ApiError.forbidden(`Bước "${step.name ?? step.role}" chỉ người cùng khoa/phòng với tài liệu mới được ${verb}`);
  }
};

/** Workflow của giấy đề xuất còn "sống" (đang chạy hoặc đã xong) — biên bản mới lập sẽ đi theo quy trình này. */
const LIVE_WORKFLOW_STATUSES = ["pending", "approved", "completed"];

/**
 * Nếu `reportId` là biên bản mà giấy đề xuất tham chiếu CHƯA duyệt xong → trả về giấy đề xuất đó (để báo lỗi/ẩn nút);
 * ngược lại (không phải biên bản, không có tham chiếu, giấy đề xuất đã xoá, hoặc đã duyệt xong) → null.
 * Dùng `findById(id, projection)` (không nối `.select`) để các unit test mock `Document` vẫn chạy.
 */
export const findProposalBlockingReport = async (reportId: any) => {
  const report: any = await Document.findById(reportId, "category referenceTo");
  if (report?.category !== DocumentCategory.REPORT) return null;

  const proposalId = report.referenceTo?.[0];
  if (!proposalId) return null;

  const proposal: any = await Document.findById(proposalId, "workflowStatus isActive documentCode");
  if (!proposal || proposal.isActive === false) return null;
  if (PROPOSAL_DONE_STATUSES.includes(proposal.workflowStatus)) return null;
  return proposal;
};

/**
 * Giấy đề xuất vừa được gửi duyệt (hoặc gửi lại) → gửi luôn các biên bản đang hoạt động của nó với CÙNG quy trình.
 * Bỏ qua biên bản đã hoàn tất/đã duyệt, hoặc đang có quy trình chạy (`submitWorkflow` tự từ chối 400 → bỏ qua im lặng).
 * KHÔNG báo bước đầu: biên bản chưa duyệt được tới khi giấy đề xuất xong; sẽ báo ở `notifyReportsReadyForApproval`.
 * Lỗi ở 1 biên bản không được làm hỏng việc gửi giấy đề xuất (đã commit) nên chỉ log.
 */
const autoSubmitReportsOfProposal = async (
  proposalId: any,
  templateId: any,
  actor: { callerDepartment?: any; isAdmin: boolean },
) => {
  try {
    const reports = await Document.find(
      {
        category: DocumentCategory.REPORT,
        isActive: true,
        referenceTo: proposalId,
        workflowStatus: { $in: ["pending", "rejected", "cancelled"] },
      },
      "_id",
    );
    for (const report of reports ?? []) {
      try {
        await submitWorkflow(report._id, templateId, actor, { notifyFirstStep: false, reuseTemplate: true });
      } catch (err: any) {
        if (err?.status !== 400) {
          logger.error(`[Auto-submit biên bản] Không gửi duyệt được biên bản "${report._id}" của giấy đề xuất "${proposalId}":`, err);
        }
      }
    }
  } catch (err) {
    logger.error(`[Auto-submit biên bản] Lỗi khi tìm biên bản của giấy đề xuất "${proposalId}":`, err);
  }
};

/**
 * Biên bản vừa được lưu → nếu giấy đề xuất đã có quy trình còn sống thì gửi duyệt luôn theo quy trình đó.
 * Trả `true` nếu đã gửi. Không bao giờ throw (biên bản đã lưu thành công, tự gửi chỉ là việc kèm theo).
 */
export const autoSubmitNewReport = async (
  reportId: any,
  proposalId: any,
  actor: { callerDepartment?: any; isAdmin: boolean },
): Promise<boolean> => {
  try {
    const latest: any = await WorkflowInstance.findOne({ documentId: proposalId })
      .sort({ createdAt: -1 })
      .select("templateId status");
    if (!latest || !LIVE_WORKFLOW_STATUSES.includes(latest.status)) return false;

    // Giấy đề xuất đã duyệt xong → biên bản duyệt được ngay, báo người duyệt bước đầu; còn đang chờ thì chưa báo.
    await submitWorkflow(reportId, latest.templateId, actor, {
      notifyFirstStep: PROPOSAL_DONE_STATUSES.includes(latest.status),
      reuseTemplate: true,
    });
    return true;
  } catch (err) {
    logger.error(`[Auto-submit biên bản] Không tự gửi duyệt được biên bản "${reportId}" (giấy đề xuất "${proposalId}"):`, err);
    return false;
  }
};

/**
 * Giấy đề xuất bị từ chối/huỷ → huỷ quy trình của các biên bản đã gửi (chỉ khi CHƯA có bước nào duyệt; trước DEV-142 có
 * thể có biên bản duyệt dở — để nguyên, không "lật" lịch sử duyệt). Biên bản về trạng thái "cancelled" = gửi lại được.
 */
const cancelReportWorkflowsOfProposal = async (proposalId: any, reason: string) => {
  try {
    const reports = await Document.find(
      { category: DocumentCategory.REPORT, isActive: true, referenceTo: proposalId, workflowStatus: "pending" },
      "_id",
    );
    for (const report of reports ?? []) {
      const wf: any = await WorkflowInstance.findOne({ documentId: report._id }).sort({ createdAt: -1 });
      if (!wf || wf.status !== "pending" || wf.currentStep !== 0 || wf.steps[0]?.status !== "pending") continue;

      wf.status = "cancelled";
      wf.steps[0].status = "cancelled";
      wf.steps[0].comment = reason;
      wf.steps[0].approvedAt = new Date();
      await withTransaction(async (session) => {
        await wf.save({ session });
        await Document.findByIdAndUpdate(report._id, { workflowStatus: "cancelled" }, { session });
      });
    }
  } catch (err) {
    logger.error(`[Auto-submit biên bản] Lỗi khi huỷ quy trình biên bản của giấy đề xuất "${proposalId}":`, err);
  }
};

/** Giấy đề xuất vừa duyệt xong → báo người duyệt bước hiện tại của các biên bản đang chờ: nay biên bản đã duyệt được. */
const notifyReportsReadyForApproval = async (proposalId: any) => {
  try {
    const reports = await Document.find(
      { category: DocumentCategory.REPORT, isActive: true, referenceTo: proposalId, workflowStatus: "pending" },
      "_id title department",
    );
    for (const report of reports ?? []) {
      const wf: any = await WorkflowInstance.findOne({ documentId: report._id }).sort({ createdAt: -1 });
      const step = wf?.status === "pending" ? wf.steps[wf.currentStep] : undefined;
      if (!step?.role) continue;
      notifyUsersByRoleName(
        step.role,
        {
          type: NotificationType.WORKFLOW_STEP_ASSIGNED,
          title: "Có tài liệu cần duyệt",
          message: `Biên bản "${report.title}" đã duyệt được (giấy đề xuất đã duyệt xong), cần bạn duyệt ở bước "${step.name ?? step.role}"`,
          resourceType: NotificationResourceType.WORKFLOW_INSTANCE,
          resourceId: wf._id,
          sendEmail: true,
        },
        ...stepNotifyArgs(step, (report as any).department),
      );
    }
  } catch (err) {
    logger.error(`[Auto-submit biên bản] Lỗi khi báo biên bản của giấy đề xuất "${proposalId}":`, err);
  }
};

/**
 * Id các biên bản đang chờ `role` duyệt NHƯNG chưa duyệt được (giấy đề xuất còn chờ) — để hộp thư chờ duyệt không hiện
 * việc chưa làm được (và số đếm chờ duyệt không đếm đôi mỗi giấy đề xuất).
 */
/**
 * DEV-149 (L2-01): id các tài liệu đang chờ `role` ở bước "cùng khoa" nhưng KHÁC khoa với người gọi — loại khỏi hộp thư.
 * Người gọi không có khoa → loại hết các việc "cùng khoa" (fail-closed).
 */
const findOtherDepartmentDocumentIds = async (pendingFilter: any, callerDepartment?: any): Promise<any[]> => {
  const waiting: any[] = await WorkflowInstance.find(
    {
      $and: [
        pendingFilter,
        { $expr: { $eq: [{ $arrayElemAt: ["$steps.sameDepartment", "$currentStep"] }, true] } },
      ],
    },
    "documentId",
  ).lean();
  if (!waiting?.length) return [];

  const ids = waiting.map((w) => w.documentId);
  if (!callerDepartment) return ids;

  const sameDept: any[] = await Document.find({ _id: { $in: ids }, department: callerDepartment }, "_id").lean();
  const keep = new Set(sameDept.map((d) => String(d._id)));
  return ids.filter((id) => !keep.has(String(id)));
};

export const findBlockedReportDocumentIds = async (pendingFilter: any): Promise<any[]> => {
  const waiting: any[] = await WorkflowInstance.find(pendingFilter, "documentId").lean();
  if (!waiting?.length) return [];

  const reports: any[] = await Document.find(
    { _id: { $in: waiting.map((w) => w.documentId) }, category: DocumentCategory.REPORT },
    "referenceTo",
  ).lean();
  const proposalIds = reports.map((r) => r.referenceTo?.[0]).filter(Boolean);
  if (!proposalIds.length) return [];

  const notDone: any[] = await Document.find(
    { _id: { $in: proposalIds }, isActive: { $ne: false }, workflowStatus: { $nin: PROPOSAL_DONE_STATUSES } },
    "_id",
  ).lean();
  const notDoneSet = new Set(notDone.map((p) => String(p._id)));
  return reports.filter((r) => notDoneSet.has(String(r.referenceTo?.[0]))).map((r) => r._id);
};

/**
 * BR-02 (docs/31_BACKEND_CODE_REVIEW.md, DEV-091, 2026-09-29): trước đây hàm
 * này KHÔNG kiểm tra gì ngoài template — submit lại được tài liệu đã duyệt
 * (đưa về "pending" → mở khoá sửa ở `updateDocumentService`, và PROPOSE_REPAIR
 * chạy lại `startAssetMaintenanceService` khi duyệt lần 2; DB dev có 1 tài
 * liệu 2 workflow "approved"), submit tài liệu khoa khác, tạo nhiều workflow
 * "pending" cho 1 tài liệu, hoặc tạo instance mồ côi với `documentId` không
 * tồn tại. Nay kiểm tra:
 *   (a) tài liệu tồn tại và còn hoạt động (`isActive`) → 404;
 *   (b) cùng khoa với tài liệu, hoặc Admin (user xác nhận "Cùng khoa +
 *       Admin", khớp quy tắc SỬA ở `updateDocumentService`) → 403. KHÁC
 *       update ở 1 điểm: thiếu `callerDepartment` thì CHẶN (fail-closed),
 *       không bỏ qua;
 *   (c) workflow gần nhất của tài liệu phải là "rejected"/"cancelled" (gửi
 *       duyệt lại) hoặc chưa có workflow nào — khớp nút "Submit"/"Gửi duyệt
 *       lại" ở `DocumentDetailPage.tsx` → 400.
 * KHÔNG giới hạn loại tài liệu (user xác nhận) — CHECK_DAMAGE (REPORT) cũng
 * cần đi qua workflow để `syncAssetOnDocumentApproved` đóng luồng sửa chữa.
 *
 * (c) chạy BÊN TRONG transaction: 2 request submit đồng thời cùng ghi
 * Document → WriteConflict → driver retry lần thua, lần retry đọc lại thấy
 * workflow "pending" vừa commit → 400, không tạo được 2 instance.
 */
const RESUBMITTABLE_WORKFLOW_STATUSES = ["rejected", "cancelled"];

export const submitWorkflow = async (
  documentId: any,
  templateId: any,
  actor: { callerDepartment?: any; isAdmin: boolean },
  // DEV-142: biên bản tự gửi duyệt chưa duyệt được (giấy đề xuất còn chờ) nên không báo người duyệt bước đầu ngay.
  // DEV-144 (B3): `reuseTemplate` = đường tự gửi (biên bản theo giấy đề xuất) dùng lại ĐÚNG quy trình đang chạy của giấy đề xuất,
  // nên không đòi mẫu còn bật; gửi duyệt trực tiếp qua API thì mẫu đã tắt bị từ chối.
  options: { notifyFirstStep?: boolean; reuseTemplate?: boolean } = {},
) => {
  const document = await Document.findById(documentId).select("department isActive category workflowStatus");
  if (!document || !document.isActive) {
    throw ApiError.notFound("Không tìm thấy tài liệu");
  }

  if (!actor.isAdmin && !isSameDepartment(document.department, actor.callerDepartment)) {
    throw ApiError.forbidden("Không có quyền gửi duyệt tài liệu của phòng ban khác");
  }

  // DEV-149 (L2-05): giấy đã duyệt/hoàn tất không gửi duyệt lại được — kể cả giấy "Hoàn tất" không có WorkflowInstance nào
  // (giấy sinh từ bảng kê, giấy nhập bù đã ký: DB dev có 851 giấy) mà kiểm `latest` bên dưới không bắt được; gửi lại sẽ
  // đưa `workflowStatus` về "pending" và mở khoá sửa nội dung.
  if (document.workflowStatus === "approved" || document.workflowStatus === "completed") {
    throw ApiError.badRequest(
      `Tài liệu đã ở trạng thái "${document.workflowStatus}", không thể gửi duyệt lại`,
    );
  }

  const template = await WorkflowTemplate.findById(templateId);
  // Sửa Technical Debt #6: dùng `ApiError` thay vì `new Error()` thuần —
  // trước đây lỗi này rơi vào nhánh 500 mặc định của global error handler
  // thay vì đúng 404 (một khi `workflow.controller.ts` được bọc `catchAsync`
  // — xem ghi chú ở DOCUMENT_ERROR_ANALYSIS.md, nằm ngoài phạm vi file này).
  if (!template) throw ApiError.notFound("Workflow template not found");
  if (template.isActive === false && !options.reuseTemplate) {
    throw ApiError.badRequest("Mẫu quy trình này đã bị tắt, không thể dùng để gửi duyệt");
  }

  const steps = template.steps.map((step) => ({
    ...step.toObject(),
    status: "pending",
  }));

  // Chuỗi ghi cần transaction: tạo WorkflowInstance + update Document
  // (gắn `workflowInstanceId`/`workflowStatus`).
  const workflow = await withTransaction(async (session) => {
    const latest = await WorkflowInstance.findOne({ documentId })
      .sort({ createdAt: -1 })
      .select("status")
      .session(session);
    if (latest && !RESUBMITTABLE_WORKFLOW_STATUSES.includes(latest.status)) {
      throw ApiError.badRequest(
        `Tài liệu đang có workflow ở trạng thái "${latest.status}", không thể gửi duyệt lại`,
      );
    }

    const [wf] = await WorkflowInstance.create(
      [
        {
          documentId,
          templateId,
          steps,
          currentStep: 0,
        },
      ],
      { session },
    );
    
    await Document.findByIdAndUpdate(
      documentId,
      {
        workflowInstanceId: wf._id,
        workflowStatus: "pending",
      },
      { session },
    );

    return wf;
  });

  // Báo cho tất cả user có role trùng với step đầu tiên — họ là người cần
  // hành động (duyệt/từ chối) tiếp theo. Không dùng `steps[0].approvedBy`
  // (chưa có giá trị lúc này) mà dùng `steps[0].role` để tìm đúng nhóm người
  // nhận, giống cách `approveStep` đối chiếu role ở dưới.
  // CHỦ Ý nằm NGOÀI transaction: đây là side-effect ngoài DB, không thuộc
  // phạm vi transaction MongoDB.
  const firstStep = workflow.steps[0];
  if (firstStep?.role && options.notifyFirstStep !== false) {
    notifyUsersByRoleName(
      firstStep.role,
      {
        type: NotificationType.WORKFLOW_STEP_ASSIGNED,
        title: "Có tài liệu cần duyệt",
        message: `Tài liệu cần bạn duyệt ở bước "${firstStep.name ?? firstStep.role}"`,
        resourceType: NotificationResourceType.WORKFLOW_INSTANCE,
        resourceId: workflow._id,
        sendEmail: true,
      },
      ...stepNotifyArgs(firstStep, document.department),
    );
  }

  // DEV-142: giấy đề xuất vừa gửi duyệt → các biên bản đang hoạt động của nó đi theo cùng quy trình.
  if (document.category === DocumentCategory.PROPOSAL) {
    await autoSubmitReportsOfProposal(documentId, templateId, actor);
  }

  return workflow;
};

/**
 * DEV-144 (B2): `WorkflowInstance` bật `optimisticConcurrency` — 2 người cùng role bấm Duyệt/Từ chối cùng lúc đều đọc bước
 * "pending" rồi `save`; người thứ hai gặp `VersionError` thay vì ghi chồng (trước đây cả hai thành công, bước cuối chạy đồng bộ
 * tài sản + gửi thông báo 2 lần). Đổi thành 409 để giao diện báo "đã có người xử lý".
 */
const rethrowWorkflowConflict = (err: any): never => {
  if (err?.name === "VersionError") {
    throw ApiError.conflict("Quy trình vừa được người khác xử lý, vui lòng tải lại trang");
  }
  throw err;
};

/**
 * Sửa Missing Validation #9 (nghiêm trọng nhất module Workflow): trước đây
 * `approveStep` nhận `userId` nhưng không dùng để kiểm tra quyền — bất kỳ
 * user đăng nhập nào cũng approve được bất kỳ step nào, không cần đúng vai
 * trò `step.role`. Nay bắt buộc truyền thêm `role` của người gọi, so khớp
 * với `step.role` trước khi cho phép thao tác.
 *
 * BREAKING CHANGE: đổi chữ ký hàm (thêm tham số `role`) — `workflow.controller.ts`
 * cần cập nhật để truyền `req.user.role.name` (hoặc tương đương) vào đây.
 *
 * ⚠️ NÂNG CẤP (2026-09-10, DEV-038 đề xuất #2 — user yêu cầu làm tiếp): thêm
 * tham số `isAdmin` (optional, mặc định `false` — KHÔNG đổi hành vi cũ nếu
 * không truyền, mọi lời gọi hiện có/test cũ vẫn chạy đúng y hệt). Trước đây
 * NGAY CẢ ADMIN cũng bị chặn 403 nếu role của họ không khớp `step.role` —
 * nếu toàn bộ user mang role được chỉ định ở 1 bước đều bị vô hiệu hoá/nghỉ
 * việc, document kẹt VĨNH VIỄN không ai xử lý được. `isAdmin===true` cho
 * phép bỏ qua check role — nhưng vẫn PHẢI ghi log rõ ràng đây là "duyệt
 * thay" (không lặng lẽ giả vờ đúng role) bằng cách gắn tiền tố vào
 * `step.comment` — `step.approvedBy` vẫn lưu ĐÚNG user thật thực hiện, nên
 * audit trail qua `WorkflowStepsView`/lịch sử vẫn minh bạch tuyệt đối.
 */
export const approveStep = async (
  workflowId: any,
  userId: any,
  role: string,
  comment?: string,
  isAdmin: boolean = false,
  // DEV-149 (L2-01): khoa của người duyệt — chỉ dùng ở bước `sameDepartment`.
  callerDepartment?: any,
) => {
  const wf = await WorkflowInstance.findById(workflowId);
  if (!wf) throw ApiError.notFound("Workflow not found");

  // Sửa Logic Bug #7: chặn thao tác tiếp trên workflow đã kết thúc
  // (approved/rejected) — trước đây 1 workflow đã "rejected" vẫn có thể bị
  // gọi approveStep tiếp, "hồi sinh" sang approved ngoài ý muốn.
  if (wf.status !== "pending") {
    throw ApiError.badRequest(
      `Workflow đã ở trạng thái "${wf.status}", không thể xử lý tiếp`,
    );
  }

  const step = wf.steps[wf.currentStep];
  if (!step) throw ApiError.badRequest("Invalid step");

  const isOverride = !!step.role && step.role !== role;
  if (isOverride && !isAdmin) {
    throw ApiError.forbidden(`Chỉ role "${step.role}" mới được duyệt bước này`);
  }
  await assertSameDepartmentStep(wf, step, { isAdmin, callerDepartment }, "duyệt");

  // DEV-142: biên bản chỉ duyệt được sau khi giấy đề xuất duyệt xong (áp cả ADMIN duyệt thay — lý do là dữ liệu tài sản,
  // xem khối chú thích DEV-142 phía trên). Từ chối biên bản vẫn được (`rejectStep` không bị chặn).
  const blockingProposal = await findProposalBlockingReport(wf.documentId);
  if (blockingProposal) {
    const code = blockingProposal.documentCode ? ` ${blockingProposal.documentCode}` : "";
    throw ApiError.badRequest(
      `Biên bản chỉ được duyệt sau khi giấy đề xuất${code} duyệt xong (hiện: "${blockingProposal.workflowStatus}")`,
    );
  }

  step.status = "approved";
  step.approvedBy = userId;
  step.comment = isOverride
    ? `[ADMIN duyệt thay role "${step.role}"]${comment ? ` ${comment}` : ""}`
    : comment;
  step.approvedAt = new Date();

  const isLastStep = wf.currentStep + 1 >= wf.steps.length;

  if (!isLastStep) {
    wf.currentStep += 1;
  } else {
    wf.status = "approved";
  }

  let document: any = null;

  // Chuỗi ghi cần transaction: save WorkflowInstance + (nếu là bước cuối)
  // update Document sang `workflowStatus: "approved"`.
  await withTransaction(async (session) => {
    await wf.save({ session });

    if (isLastStep) {
      document = await Document.findByIdAndUpdate(
        wf.documentId,
        { workflowStatus: "approved" },
        { new: true, session },
      );
    }
  }).catch(rethrowWorkflowConflict);

  if (isLastStep) {
    // 🔗 GIAI ĐOẠN 3 — đồng bộ trạng thái Asset (nếu document này liên quan
    // tới PROPOSE_REPAIR/CONFIRM_STATUS). Xem giải thích đầy đủ ở
    // `syncAssetOnDocumentApproved`. CHỦ Ý gọi SAU KHI transaction phía
    // trên đã commit xong — nếu người tạo document xem lại ngay khi nhận
    // thông báo, trạng thái asset đã được cập nhật xong, và lỗi đồng bộ
    // Asset (nếu có) sẽ không làm rollback việc duyệt Document đã chắc
    // chắn thành công.
    if (document) {
      await syncAssetOnDocumentApproved(document, userId);
      // DEV-142: giấy đề xuất duyệt xong → báo người duyệt các biên bản đang chờ (nay đã duyệt được).
      if (document.category === DocumentCategory.PROPOSAL) {
        await notifyReportsReadyForApproval(document._id);
      }
    }

    // Duyệt xong TOÀN BỘ workflow — báo cho người tạo document biết kết quả
    // cuối cùng. Dùng `document?.createdBy` (optional) vì schema Document
    // không bắt buộc field này (xem `document.model.ts` — `createdBy` không
    // `required: true`) — bỏ qua thay vì throw nếu thiếu.
    if (document?.createdBy) {
      createNotification({
        recipient: document.createdBy,
        createdBy: userId,
        type: NotificationType.WORKFLOW_APPROVED,
        title: "Tài liệu đã được duyệt",
        message: `Tài liệu "${document.title}" đã được duyệt toàn bộ workflow`,
        resourceType: NotificationResourceType.DOCUMENT,
        resourceId: document._id,
      });
    }
  } else {
    // Còn bước tiếp theo — báo cho nhóm role phụ trách bước kế.
    const nextStep = wf.steps[wf.currentStep];
    if (nextStep?.role) {
      let nextArgs: [] | [{ departmentId: any }] = [];
      if (nextStep.sameDepartment) {
        const doc: any = await Document.findById(wf.documentId, "department");
        nextArgs = stepNotifyArgs(nextStep, doc?.department);
      }
      notifyUsersByRoleName(
        nextStep.role,
        {
          createdBy: userId,
          type: NotificationType.WORKFLOW_STEP_ASSIGNED,
          title: "Có tài liệu cần duyệt",
          message: `Tài liệu cần bạn duyệt ở bước "${nextStep.name ?? nextStep.role}"`,
          resourceType: NotificationResourceType.WORKFLOW_INSTANCE,
          resourceId: wf._id,
          sendEmail: true,
        },
        ...nextArgs,
      );
    }
  }

  return wf;
};

/**
 * BREAKING CHANGE: đổi chữ ký hàm (thêm tham số `role`) — cùng lý do như
 * `approveStep`.
 *
 * ⚠️ NÂNG CẤP (2026-09-10, DEV-038 đề xuất #2) — thêm tham số `isAdmin`,
 * cùng lý do/cách làm với `approveStep` (xem giải thích đầy đủ ở đó).
 */
export const rejectStep = async (
  workflowId: any,
  userId: any,
  role: string,
  comment?: string,
  isAdmin: boolean = false,
  // DEV-149 (L2-01): khoa của người từ chối — chỉ dùng ở bước `sameDepartment`.
  callerDepartment?: any,
) => {
  const wf = await WorkflowInstance.findById(workflowId);
  if (!wf) throw ApiError.notFound("Workflow not found");

  if (wf.status !== "pending") {
    throw ApiError.badRequest(
      `Workflow đã ở trạng thái "${wf.status}", không thể xử lý tiếp`,
    );
  }

  const step = wf.steps[wf.currentStep];
  // Sửa Logic Bug #6: `rejectStep` trước đây thiếu check `step` tồn tại
  // (khác `approveStep` đã có) — nếu `currentStep` vượt bound, dòng gán field
  // tiếp theo sẽ throw `TypeError` runtime không được catch.
  if (!step) throw ApiError.badRequest("Invalid step");

  const isOverride = !!step.role && step.role !== role;
  if (isOverride && !isAdmin) {
    throw ApiError.forbidden(
      `Chỉ role "${step.role}" mới được từ chối bước này`,
    );
  }
  await assertSameDepartmentStep(wf, step, { isAdmin, callerDepartment }, "từ chối");

  step.status = "rejected";
  step.approvedBy = userId;
  step.comment = isOverride
    ? `[ADMIN từ chối thay role "${step.role}"]${comment ? ` ${comment}` : ""}`
    : comment;
  step.approvedAt = new Date();

  wf.status = "rejected";

  let document: any = null;

  // Chuỗi ghi cần transaction: save WorkflowInstance + update Document
  // sang `workflowStatus: "rejected"`.
  await withTransaction(async (session) => {
    await wf.save({ session });

    document = await Document.findByIdAndUpdate(
      wf.documentId,
      { workflowStatus: "rejected" },
      { new: true, session },
    );
  }).catch(rethrowWorkflowConflict);

  // DEV-142: giấy đề xuất bị từ chối → huỷ quy trình các biên bản đã tự gửi (gửi lại giấy đề xuất thì biên bản tự gửi lại).
  if (document?.category === DocumentCategory.PROPOSAL) {
    await cancelReportWorkflowsOfProposal(document._id, "Giấy đề xuất bị từ chối — tự huỷ quy trình duyệt biên bản");
  }

  if (document?.createdBy) {
    createNotification({
      recipient: document.createdBy,
      createdBy: userId,
      type: NotificationType.WORKFLOW_REJECTED,
      title: "Tài liệu bị từ chối",
      message: comment
        ? `Tài liệu "${document.title}" bị từ chối: ${comment}`
        : `Tài liệu "${document.title}" bị từ chối`,
      resourceType: NotificationResourceType.DOCUMENT,
      resourceId: document._id,
      priority: NotificationPriority.HIGH,
    });
  }

  return wf;
};

/* =====================================================================
   BỔ SUNG THÊM (thuần additive — KHÔNG sửa 4 hàm gốc phía trên)

   Lý do bổ sung: 4 hàm gốc (createWorkflowTemplate/submitWorkflow/
   approveStep/rejectStep) chỉ đủ để "vận hành" 1 workflow, nhưng thiếu 3
   khả năng cơ bản mà bất kỳ hệ thống duyệt nào cũng cần:
     1. Xem lại chi tiết 1 workflow instance (đã duyệt tới đâu, ai duyệt).
     2. "Hộp thư chờ duyệt" — người có quyền duyệt tự tra được việc nào
        đang chờ mình, thay vì chỉ biết qua Notification.
     3. Huỷ workflow submit nhầm KHI CHƯA có ai duyệt bước nào — quan
        trọng với module Asset (Giai đoạn 3): nếu không có cách huỷ, 1
        đề xuất sửa chữa (PROPOSE_REPAIR) tạo nhầm sẽ kẹt vĩnh viễn ở
        workflowStatus="pending", chặn không cho tạo đề xuất mới cho asset
        đó (`findPendingRepairProposalForAsset`), cho tới khi có ai đó có
        quyền duyệt bấm reject giúp.
===================================================================== */

/**
 * DEV-149 (L2-03): người xem quy trình của 1 tài liệu — cùng quy tắc XEM chi tiết tài liệu (`GET /documents/:id`): ADMIN /
 * `DOCUMENT_VIEW_ALL_DEPARTMENTS` / cùng khoa với tài liệu / role có mặt ở một bước LIÊN KHOA của quy trình (Vật tư-TTB,
 * Ban giám đốc...). Bước `sameDepartment` (trưởng khoa) KHÔNG mở đường xem cho khoa khác. Trước đây chỉ cần `WORKFLOW_VIEW`
 * nên user khoa B đọc được tên bước, người duyệt và ghi chú duyệt/từ chối của giấy khoa A.
 */
export interface WorkflowViewer {
  isAdmin: boolean;
  canViewAllDepartments?: boolean;
  callerDepartment?: any;
  callerRole?: string;
}

const assertCanViewWorkflowOfDocument = async (documentId: any, viewer: WorkflowViewer) => {
  if (canViewAcrossDepartments(viewer)) return;

  const document: any = await Document.findById(documentId, "department");
  if (isSameDepartment(document?.department, viewer.callerDepartment)) return;

  if (viewer.callerRole) {
    const all: any[] = await WorkflowInstance.find({ documentId }).select("steps.role steps.sameDepartment").lean();
    const participates = all.some((w) =>
      (w.steps ?? []).some((st: any) => st.role === viewer.callerRole && !st.sameDepartment),
    );
    if (participates) return;
  }
  throw ApiError.forbidden("Không có quyền xem quy trình duyệt của tài liệu thuộc phòng ban khác");
};

/**
 * 📌 GET BY ID — xem chi tiết 1 workflow instance, kèm tên template và
 * người đã duyệt từng bước (populate).
 */
export const getWorkflowById = async (workflowId: any, viewer: WorkflowViewer) => {
  const wf = await WorkflowInstance.findById(workflowId)
    .populate("templateId", "name")
    .populate("steps.approvedBy", "username fullName");

  if (!wf) throw ApiError.notFound("Workflow not found");

  await assertCanViewWorkflowOfDocument(wf.documentId, viewer);
  return wf;
};

/**
 * 📌 GET BY DOCUMENT — tìm workflow instance gắn với 1 document. Hữu ích
 * khi chỉ có `documentId` trong tay (VD từ `GET /api/documents?relatedAsset=`)
 * và cần biết đang duyệt tới đâu, mà không nhớ `workflowInstanceId`.
 *
 * Trả về workflow MỚI NHẤT nếu document từng được submit nhiều lần (VD:
 * submit lần đầu bị huỷ, rồi submit lại lần 2 với template khác) — sắp
 * xếp theo `createdAt` giảm dần.
 */
export const getWorkflowByDocument = async (documentId: any, viewer: WorkflowViewer) => {
  const wf = await WorkflowInstance.findOne({ documentId })
    .sort({ createdAt: -1 })
    .populate("templateId", "name")
    .populate("steps.approvedBy", "username fullName");

  // DEV-154 (L7-06, user chốt 2026-12-14): giấy chưa có quy trình là trạng thái bình thường, không phải lỗi → trả `null` (200) thay vì 404
  // (trước đây 97% lỗi 404 trong số liệu hiệu năng là câu hỏi này). Vẫn kiểm quyền xem tài liệu TRƯỚC khi trả lời, nên người không được
  // xem tài liệu khoa khác vẫn nhận 403 và không dò được giấy nào đã/chưa có quy trình.
  await assertCanViewWorkflowOfDocument(documentId, viewer);
  return wf ?? null;
};

/**
 * 📌 GET PENDING APPROVALS (hộp thư chờ duyệt) — danh sách workflow đang
 * ở trạng thái "pending" VÀ bước hiện tại (`steps[currentStep]`) khớp với
 * `role` của người gọi. Đây chính là danh sách "việc đang chờ TÔI duyệt".
 *
 * Dùng `$expr` + `$arrayElemAt` để so khớp `steps[currentStep].role` ngay
 * trong query MongoDB (không load hết rồi filter ở Node) — hiệu quả hơn
 * khi số lượng workflow instance lớn.
 *
 * Chỉ READ, không cần transaction.
 */
export const getPendingApprovalsForRole = async (
  role: string,
  query: any = {},
  // DEV-149 (L2-01): khoa của người gọi — việc ở bước "cùng khoa" chỉ hiện cho người cùng khoa với tài liệu.
  callerDepartment?: any,
) => {
  const { page = 1, limit = 10 } = query;
  const pageNumber = Math.max(parseInt(page, 10), 1);
  const pageSize = Math.max(parseInt(limit, 10), 1);
  const skip = (pageNumber - 1) * pageSize;

  const pendingFilter = {
    status: "pending" as const,
    $expr: {
      $eq: [{ $arrayElemAt: ["$steps.role", "$currentStep"] }, role],
    },
  };

  // DEV-142: bỏ biên bản chưa duyệt được (giấy đề xuất còn chờ) khỏi hộp thư — chưa có việc cho người duyệt làm.
  const blockedDocumentIds = [
    ...(await findBlockedReportDocumentIds(pendingFilter)),
    ...(await findOtherDepartmentDocumentIds(pendingFilter, callerDepartment)),
  ];
  const filter =
    blockedDocumentIds.length > 0 ? { ...pendingFilter, documentId: { $nin: blockedDocumentIds } } : pendingFilter;

  const [data, total] = await Promise.all([
    WorkflowInstance.find(filter)
      .populate("documentId", "documentCode title subType")
      .populate("templateId", "name")
      .sort({ createdAt: 1 }) // cũ nhất trước — ưu tiên xử lý việc chờ lâu nhất
      .skip(skip)
      .limit(pageSize),
    WorkflowInstance.countDocuments(filter),
  ]);

  return {
    data,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

/**
 * 📌 GET WORKFLOW HISTORY — "Lịch sử duyệt" (2026-09-10, user yêu cầu trực
 * tiếp). KHÁC `getPendingApprovalsForRole` ở 2 điểm:
 *
 *   1. `getPendingApprovalsForRole` CHỈ khớp `status:"pending"` VÀ đúng
 *      `steps[currentStep].role` — nghĩa là "việc ĐANG chờ TÔI duyệt ngay
 *      bây giờ". Hàm này khớp BẤT KỲ phần tử nào trong `steps[]` có
 *      `role` trùng (`{"steps.role": actor.role}` — Mongo tự hiểu là "match
 *      nếu MỘT phần tử bất kỳ của mảng thoả field này", multikey index) —
 *      tức "mọi workflow mà role của tôi từng/đang phải xử lý", bất kể
 *      workflow đó hiện đang ở bước nào hay đã kết thúc chưa. Vì vậy 1
 *      workflow đã đi QUA bước của role này (approved/rejected bởi role đó)
 *      rồi chuyển sang bước khác VẪN xuất hiện ở lịch sử — đúng ngữ nghĩa
 *      "lịch sử", không phải "việc còn tồn đọng".
 *   2. Không hard-code `status:"pending"` — nhận thêm filter `status` TUỲ
 *      CHỌN (`QueryWorkflowHistoryDTO`) để xem riêng từng loại kết quả
 *      (đã duyệt/bị từ chối/đã huỷ/hoàn tất/vẫn đang chờ).
 *
 * `actor.isAdmin`: ADMIN xem TOÀN BỘ lịch sử, không lọc theo role — cùng
 * convention "ADMIN xem tất cả" đã áp dụng cho Audit Logs/Import History
 * (`excel.controller.ts` `getImportHistory`). Khác `getPendingApprovalsForRole`
 * (giữ NGUYÊN hành vi cũ — không sửa hàm đó, ADMIN gọi `/pending` vẫn trả
 * rỗng như trước giờ vì không step nào có `role:"ADMIN"`) — hàm MỚI này
 * không kế thừa giới hạn đó, vì mục đích của "lịch sử" đúng nghĩa là công
 * cụ giám sát/tra cứu, không phải hộp thư công việc cá nhân.
 *
 * Sort `createdAt: -1` (MỚI NHẤT trước) — ngược với `/pending` (`createdAt: 1`,
 * cũ nhất trước vì đó là hàng đợi công việc, ưu tiên xử lý việc chờ lâu
 * nhất trước).
 */
export const getWorkflowHistoryForUser = async (
  actor: { role: string; isAdmin: boolean },
  query: any = {},
) => {
  const { page = 1, limit = 10, status } = query;
  const pageNumber = Math.max(parseInt(page, 10), 1);
  const pageSize = Math.max(parseInt(limit, 10), 1);
  const skip = (pageNumber - 1) * pageSize;

  const filter: any = actor.isAdmin ? {} : { "steps.role": actor.role };
  if (status) filter.status = status;

  const [data, total] = await Promise.all([
    WorkflowInstance.find(filter)
      .populate("documentId", "documentCode title subType")
      .populate("templateId", "name")
      .populate("steps.approvedBy", "username fullName")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize),
    WorkflowInstance.countDocuments(filter),
  ]);

  return {
    data,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

/**
 * 📌 CANCEL — huỷ workflow do CHÍNH người tạo document rút lại, CHỈ khi
 * CHƯA có ai duyệt bước nào (`currentStep === 0` và bước đó còn "pending").
 * Nếu đã có bước nào được duyệt, không cho huỷ nữa (phải đi tiếp hoặc chờ
 * approver từ chối) — tránh việc người tạo "lật kèo" sau khi quy trình đã
 * bắt đầu chạy thật.
 *
 * Set `status: "cancelled"` (giá trị enum MỚI, bổ sung thêm — xem
 * `workflowInstance.model.ts`) — KHÔNG dùng lại "rejected" để giữ phân
 * biệt rõ "bị approver từ chối" và "người tạo tự rút lại".
 */
export const cancelWorkflow = async (
  workflowId: any,
  userId: any,
  comment?: string,
) => {
  const wf = await WorkflowInstance.findById(workflowId);
  if (!wf) throw ApiError.notFound("Workflow not found");

  if (wf.status !== "pending") {
    throw ApiError.badRequest(
      `Workflow đã ở trạng thái "${wf.status}", không thể huỷ`,
    );
  }

  if (wf.currentStep !== 0 || wf.steps[0]?.status !== "pending") {
    throw ApiError.badRequest(
      "Chỉ có thể huỷ workflow khi CHƯA có bước nào được duyệt — workflow này đã có tiến triển, không thể huỷ nữa",
    );
  }

  const document = await Document.findById(wf.documentId);
  if (!document) throw ApiError.notFound("Document not found");

  // CHỈ người tạo document mới được huỷ — không phải approver, không phải
  // admin (nếu cần cho admin huỷ hộ, nên đi qua route riêng có check
  // quyền rõ ràng, không gộp chung vào đây).
  if (String(document.createdBy) !== String(userId)) {
    throw ApiError.forbidden("Chỉ người tạo tài liệu mới được huỷ workflow này");
  }

  wf.status = "cancelled";
  wf.steps[0].status = "cancelled";
  wf.steps[0].comment = comment || "Huỷ bởi người tạo tài liệu";
  wf.steps[0].approvedAt = new Date();

  // Chuỗi ghi cần transaction: save WorkflowInstance + update Document
  // sang `workflowStatus: "cancelled"`.
  await withTransaction(async (session) => {
    await wf.save({ session });

    await Document.findByIdAndUpdate(
      wf.documentId,
      { workflowStatus: "cancelled" },
      { session },
    );
  }).catch(rethrowWorkflowConflict);

  // DEV-142: giấy đề xuất bị huỷ → huỷ quy trình các biên bản đã tự gửi.
  if (document.category === DocumentCategory.PROPOSAL) {
    await cancelReportWorkflowsOfProposal(document._id, "Giấy đề xuất bị huỷ — tự huỷ quy trình duyệt biên bản");
  }

  return wf;
};

/**
 * 📌 COMPLETE — đánh dấu CÔNG VIỆC THỰC TẾ đã hoàn tất, sau khi workflow đã
 * `"approved"` (duyệt xong toàn bộ các bước). KHÁC với `"approved"`:
 * `"approved"` chỉ có nghĩa là ĐÃ ĐƯỢC CHO PHÉP thực hiện (VD: đề xuất mua
 * sắm được duyệt chi tiền), CHƯA chắc việc đó đã làm xong ngoài thực tế
 * (VD: chưa mua hàng/nhận hàng). `complete` là bước đóng hẳn quy trình sau
 * khi việc thực tế đã xong.
 *
 * Điều kiện: workflow phải đang ở đúng trạng thái `"approved"` — không cho
 * complete 1 workflow còn `"pending"`/đã `"rejected"`/`"cancelled"` (không
 * có ý nghĩa gì để "hoàn tất" 1 việc còn chưa được duyệt hoặc đã bị huỷ).
 *
 * Người thực hiện: CHỈ người tạo document — cùng nguyên tắc với
 * `cancelWorkflow` (người yêu cầu ban đầu là người xác nhận đã nhận được
 * kết quả, không phải approver hay ai khác).
 */
export const completeWorkflow = async (
  workflowId: any,
  userId: any,
  comment?: string,
) => {
  const wf = await WorkflowInstance.findById(workflowId);
  if (!wf) throw ApiError.notFound("Workflow not found");

  if (wf.status !== "approved") {
    throw ApiError.badRequest(
      `Chỉ có thể đánh dấu hoàn tất khi workflow đã "approved" (hiện tại: "${wf.status}")`,
    );
  }

  const document = await Document.findById(wf.documentId);
  if (!document) throw ApiError.notFound("Document not found");

  if (String(document.createdBy) !== String(userId)) {
    throw ApiError.forbidden(
      "Chỉ người tạo tài liệu mới được đánh dấu hoàn tất workflow này",
    );
  }

  wf.status = "completed";

  // Chuỗi ghi cần transaction: save WorkflowInstance + update Document
  // sang `workflowStatus: "completed"`.
  await withTransaction(async (session) => {
    await wf.save({ session });

    await Document.findByIdAndUpdate(
      wf.documentId,
      { workflowStatus: "completed" },
      { session },
    );
  }).catch(rethrowWorkflowConflict);

  // Không cần đụng tới `wf.steps` — các bước đã "approved" từ trước, việc
  // "complete" là hành động Ở CẤP WORKFLOW/DOCUMENT, không phải thêm 1 bước
  // duyệt mới. `comment` (nếu có) chỉ mang tính ghi chú, lưu tạm ở response
  // trả về chứ không có chỗ lưu cố định trong schema hiện tại (không có
  // field "completionComment" — nếu cần lưu lại, đây là điểm mở rộng sau).
  return { ...wf.toObject(), completionComment: comment };
};
