// services/inventory/consumableItem.service.ts
//
// Roadmap B3 (Quản lý vật tư tiêu hao, 2026-09-15, user chỉ định implement
// phương án ĐẦY ĐỦ sau khi xác nhận qua AskUserQuestion: tồn kho theo TỪNG
// khoa/phòng ban, ĐẦY ĐỦ lịch sử giao dịch, CÓ cảnh báo tồn kho thấp tự
// động). Xem giải thích thiết kế đầy đủ ở
// `interfaces/inventory/consumableItem.interface.ts`.

import mongoose from "mongoose";
import Department from "../../models/departments/department.model";
import { ConsumableItem } from "../../models/inventory/consumableItem.model";
import { ConsumableCategory } from "../../models/inventory/consumableCategory.model";
import {
  ConsumableTransaction,
} from "../../models/inventory/consumableTransaction.model";
import { ConsumableTransactionType } from "../../interfaces/inventory/consumableTransaction.interface";
import ApiError from "../../shared/errors/ApiError";
import { escapeRegex } from "../../shared/utils/regex.util";
import { withTransaction } from "../../shared/utils/withTransaction";
import { runBulkDelete } from "../../shared/utils/bulkDelete.util";
import { assertDepartmentNotDeleted } from "../../shared/helpers/departmentLookup.helper";

const ITEM_POPULATE = [
  { path: "department", select: "code name" },
  { path: "category", select: "code name" },
  { path: "createdBy", select: "username fullName" },
  { path: "updatedBy", select: "username fullName" },
];

/** Kiểm tra nhóm vật tư tồn tại + đang hoạt động — dùng cho create/update. */
const validateCategoryActive = async (categoryId: any) => {
  const category = await ConsumableCategory.findOne({ _id: categoryId, isActive: true });
  if (!category) {
    throw ApiError.badRequest("Nhóm vật tư không tồn tại hoặc đã bị xoá");
  }
};

/** `isLowStock` — TÍNH THÊM (không lưu DB), cùng pattern `isOverdue` ở `assetMaintenancePlan.service.ts`. */
const withIsLowStock = (item: any) => {
  const obj = item.toObject ? item.toObject() : item;
  return {
    ...obj,
    isLowStock: obj.isActive && obj.quantityOnHand <= obj.minStockThreshold,
  };
};

/**
 * 📌 CREATE — tạo 1 vật tư mới cho 1 phòng ban. Nếu có `initialQuantity` >
 * 0, tự tạo kèm 1 giao dịch NHẬP "Tồn kho ban đầu" trong CÙNG transaction —
 * không cho phép `quantityOnHand` khác 0 mà không có giao dịch tương ứng
 * (giữ đúng bất biến "quantityOnHand luôn khớp SUM(transactions)").
 */
export const createConsumableItemService = async (payload: any, userId?: any) => {
  const department = await Department.findById(payload.department);
  if (!department) {
    throw ApiError.notFound("Không tìm thấy phòng ban");
  }
  // BR-06 (DEV-100): khoa đã xoá mềm không nhận dữ liệu mới.
  assertDepartmentNotDeleted(department);

  if (payload.category) {
    await validateCategoryActive(payload.category);
  }

  const duplicated = await ConsumableItem.findOne({
    department: payload.department,
    name: payload.name,
  });
  if (duplicated) {
    throw ApiError.conflict(
      `Phòng ban "${department.name}" đã có vật tư tên "${payload.name}" — sửa vật tư hiện có thay vì tạo trùng.`,
    );
  }

  const initialQuantity = payload.initialQuantity ?? 0;

  const item = await withTransaction(async (session) => {
    const [created] = await ConsumableItem.create(
      [
        {
          name: payload.name,
          unit: payload.unit,
          category: payload.category,
          department: payload.department,
          quantityOnHand: initialQuantity,
          minStockThreshold: payload.minStockThreshold ?? 0,
          createdBy: userId,
        },
      ],
      { session },
    );

    if (initialQuantity > 0) {
      await ConsumableTransaction.create(
        [
          {
            consumableItem: created._id,
            type: ConsumableTransactionType.IN,
            quantity: initialQuantity,
            balanceAfter: initialQuantity,
            reason: "Tồn kho ban đầu",
            performedBy: userId,
          },
        ],
        { session },
      );
    }

    return created;
  }).catch((err) => {
    // DEV-153 (L6-11): 2 yêu cầu tạo cùng tên đồng thời cùng qua `findOne` ở trên — chỉ mục duy nhất {khoa, tên} chặn bên sau
    // (E11000); trả đúng câu trùng tên thay vì câu lỗi chung của chỉ mục kép.
    if (err?.code === 11000) {
      throw ApiError.conflict(
        `Phòng ban "${department.name}" đã có vật tư tên "${payload.name}" — sửa vật tư hiện có thay vì tạo trùng.`,
      );
    }
    throw err;
  });

  return withIsLowStock(await item.populate(ITEM_POPULATE));
};

/**
 * 📌 LIST — danh sách vật tư, phân trang. Không tự động giới hạn theo
 * phòng ban của người gọi (cùng nguyên tắc RBAC đơn giản đã áp dụng cho
 * domain Asset — `getAllAssetsService` chỉ lọc `department` khi FE CHỦ ĐỘNG
 * truyền `?department=`, xem `asset.service.ts`); FE tự lọc theo nhu cầu.
 */
export const getAllConsumableItemsService = async (query: any) => {
  const {
    page = 1,
    limit = 20,
    search,
    department,
    category,
    isActive,
    lowStockOnly,
  } = query;

  const pageNumber = Math.max(parseInt(page, 10) || 1, 1);
  const pageSize = Math.max(parseInt(limit, 10) || 20, 1);
  const skip = (pageNumber - 1) * pageSize;

  const filter: Record<string, unknown> = {};
  if (department) filter.department = department;
  if (category) filter.category = category;
  filter.isActive = isActive !== undefined ? isActive : true;

  if (search) {
    const safeKeyword = escapeRegex(search);
    filter.name = { $regex: safeKeyword, $options: "i" };
  }

  if (lowStockOnly) {
    filter.$expr = { $lte: ["$quantityOnHand", "$minStockThreshold"] };
  }

  const [items, total] = await Promise.all([
    ConsumableItem.find(filter)
      .populate(ITEM_POPULATE)
      .sort({ name: 1 })
      .skip(skip)
      .limit(pageSize),
    ConsumableItem.countDocuments(filter),
  ]);

  return {
    data: items.map(withIsLowStock),
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

/** Tìm 1 item theo ID hoặc throw — dùng chung cho getById/update/transaction. */
const findConsumableItemOrFail = async (itemId: any) => {
  if (!mongoose.Types.ObjectId.isValid(itemId)) {
    throw ApiError.badRequest("ID vật tư không hợp lệ");
  }

  const item = await ConsumableItem.findById(itemId);
  if (!item) {
    throw ApiError.notFound("Không tìm thấy vật tư");
  }
  return item;
};

export const getConsumableItemByIdService = async (itemId: any) => {
  const item = await findConsumableItemOrFail(itemId);
  return withIsLowStock(await item.populate(ITEM_POPULATE));
};

/**
 * 📌 UPDATE — sửa thông tin cơ bản (tên/đơn vị/nhóm/ngưỡng cảnh báo/trạng
 * thái hoạt động). CHỦ Ý KHÔNG cho sửa `department` (đổi phòng ban thực
 * chất là "chuyển kho" — nghiệp vụ khác hẳn, chưa có yêu cầu, không tự suy
 * đoán) và KHÔNG cho sửa `quantityOnHand` trực tiếp (chỉ qua giao dịch).
 */
export const updateConsumableItemService = async (
  itemId: any,
  payload: any,
  userId?: any,
) => {
  const item = await findConsumableItemOrFail(itemId);

  if (payload.name !== undefined) {
    const duplicated = await ConsumableItem.findOne({
      _id: { $ne: item._id },
      department: item.department,
      name: payload.name,
    });
    if (duplicated) {
      throw ApiError.conflict(
        `Phòng ban đã có vật tư khác tên "${payload.name}".`,
      );
    }
    item.name = payload.name;
  }
  if (payload.unit !== undefined) item.unit = payload.unit;
  if (payload.category !== undefined) {
    if (payload.category) await validateCategoryActive(payload.category);
    item.category = payload.category || undefined;
  }
  // BR-06 (DEV-100): khôi phục (ẩn → hoạt động) vật tư của khoa đã xoá mềm
  // sẽ làm tồn kho "sống lại" trong khoa đang bị ẩn — chặn, admin khôi phục
  // khoa trước. Áp cho cả khôi phục đơn lẻ lẫn hàng loạt (cùng đi qua đây).
  if (payload.isActive === true && item.isActive === false) {
    const department = await Department.findById(item.department);
    if (department) assertDepartmentNotDeleted(department);
  }
  // DEV-153 (L6-07b): khôi phục vật tư vào nhóm đã bị xoá thì vật tư "hoạt động" nằm trong nhóm ẩn (xoá nhóm chỉ kiểm vật tư đang
  // hoạt động) — buộc khôi phục nhóm hoặc đổi sang nhóm khác trước. Cùng đường với khôi phục hàng loạt.
  if (payload.isActive === true && item.isActive === false && item.category) {
    const categoryActive = await ConsumableCategory.exists({ _id: item.category, isActive: true });
    if (!categoryActive) {
      throw ApiError.badRequest(
        "Nhóm vật tư của vật tư này đã bị xoá — khôi phục nhóm đó hoặc chọn nhóm khác trước khi khôi phục vật tư",
      );
    }
  }
  if (payload.isActive !== undefined) item.isActive = payload.isActive;

  // Đổi ngưỡng cảnh báo → reset cờ "đã gửi cảnh báo", cùng pattern
  // `warrantyAlertSentAt` reset khi `warrantyExpiredAt` đổi ở
  // `updateAssetService`: để cron tự đánh giá lại đúng theo ngưỡng MỚI ở
  // lần chạy kế tiếp, tránh vừa lỡ 1 lần cảnh báo do dùng ngưỡng cũ.
  if (
    payload.minStockThreshold !== undefined &&
    payload.minStockThreshold !== item.minStockThreshold
  ) {
    item.minStockThreshold = payload.minStockThreshold;
    item.lowStockAlertSentAt = null;
  }

  item.updatedBy = userId;
  await item.save();

  return withIsLowStock(await item.populate(ITEM_POPULATE));
};

/**
 * 📌 BULK DELETE (xoá mềm hàng loạt — DEV-060, 2026-09-16). Vật tư tiêu hao
 * KHÔNG có service delete riêng — "xoá mềm" từng dòng vốn đã là gọi
 * `updateConsumableItemService(id, {isActive:false})` (xem `ConsumablesListPage`
 * FE), nên bulk cũng gọi lại đúng hàm UPDATE này, KHÔNG viết logic mới.
 */
export const bulkDeleteConsumableItemService = async (ids: string[], userId?: any) => {
  return runBulkDelete(ids, (id) => updateConsumableItemService(id, { isActive: false }, userId));
};

/**
 * 📌 BULK RESTORE (khôi phục hàng loạt — DEV-062, 2026-09-17). Chưa có
 * route/service restore ĐƠN LẺ nào cho ConsumableItem (khác Asset/
 * AssetCategory/ConsumableCategory) — frontend hiện tại tự khôi phục qua
 * `updateConsumableItemService(id, {isActive:true})` (permission
 * CONSUMABLE_UPDATE, cùng permission với `bulkDeleteConsumableItemService`
 * ở trên). Bulk restore tái dùng ĐÚNG cách đó, KHÔNG tạo service/route
 * restore đơn lẻ mới ngoài phạm vi yêu cầu.
 */
export const bulkRestoreConsumableItemService = async (ids: string[], userId?: any) => {
  return runBulkDelete(ids, (id) => updateConsumableItemService(id, { isActive: true }, userId), "Khôi phục thất bại");
};

/**
 * 📌 NHẬP/XUẤT KHO — tạo 1 giao dịch, cập nhật `quantityOnHand` ATOMIC
 * trong CÙNG 1 Mongo transaction (tránh race condition khi 2 người nhập/xuất
 * cùng lúc 1 item — `ConsumableItem`/`ConsumableTransaction` PHẢI ghi cùng
 * lúc hoặc không ghi gì cả).
 */
export const createConsumableTransactionService = async (
  itemId: any,
  payload: any,
  userId?: any,
) => {
  if (!mongoose.Types.ObjectId.isValid(itemId)) {
    throw ApiError.badRequest("ID vật tư không hợp lệ");
  }

  const transaction = await withTransaction(async (session) => {
    const item = await ConsumableItem.findById(itemId).session(session);
    if (!item) {
      throw ApiError.notFound("Không tìm thấy vật tư");
    }
    if (!item.isActive) {
      throw ApiError.badRequest("Vật tư đã ngừng theo dõi, không thể nhập/xuất kho");
    }

    const delta = payload.type === ConsumableTransactionType.IN ? payload.quantity : -payload.quantity;
    const newQuantity = item.quantityOnHand + delta;

    if (newQuantity < 0) {
      throw ApiError.badRequest(
        `Không đủ tồn kho — hiện có ${item.quantityOnHand} ${item.unit}, không thể xuất ${payload.quantity} ${item.unit}.`,
      );
    }

    item.quantityOnHand = newQuantity;
    // Đã nhập vượt lại ngưỡng → reset cờ cảnh báo để lần tới xuống thấp lại
    // được cảnh báo mới, không bị "kẹt" ở trạng thái đã gửi 1 lần rồi thôi.
    if (newQuantity > item.minStockThreshold) {
      item.lowStockAlertSentAt = null;
    }
    await item.save({ session });

    const [created] = await ConsumableTransaction.create(
      [
        {
          consumableItem: item._id,
          type: payload.type,
          quantity: payload.quantity,
          balanceAfter: newQuantity,
          reason: payload.reason,
          performedBy: userId,
        },
      ],
      { session },
    );

    return created;
  });

  return transaction.populate({ path: "performedBy", select: "username fullName" });
};

/** 📌 LỊCH SỬ GIAO DỊCH theo 1 item, mới nhất trước, phân trang. */
export const getConsumableTransactionsService = async (itemId: any, query: any) => {
  await findConsumableItemOrFail(itemId);

  const { page = 1, limit = 20 } = query;
  const pageNumber = Math.max(parseInt(page, 10) || 1, 1);
  const pageSize = Math.max(parseInt(limit, 10) || 20, 1);
  const skip = (pageNumber - 1) * pageSize;

  const filter = { consumableItem: itemId };

  const [transactions, total] = await Promise.all([
    ConsumableTransaction.find(filter)
      .populate({ path: "performedBy", select: "username fullName" })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize),
    ConsumableTransaction.countDocuments(filter),
  ]);

  return {
    data: transactions,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};
