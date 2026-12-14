import mongoose from "mongoose";
import { AssetCategory } from "../../../models/assets/assetCategory.model";
import { Asset } from "../../../models/assets/asset.model";
import ApiError from "../../../shared/errors/ApiError";
import {
  ASSET_CATEGORY_UPDATE_WHITELIST,
  pickWhitelisted,
} from "../assets.constants";
import { escapeRegex } from "../../../shared/utils/regex.util";
import { runBulkDelete } from "../../../shared/utils/bulkDelete.util";
import { AssetType } from "../../../interfaces/assets/asset.interface";
import {
  ASSET_TYPE_LABELS,
  assertCategoryOfType,
  getAllDescendantCategoryIds,
  getBranchCategoryIds,
  getCategoryRootType,
  requireCategoryRootType,
  UNTYPED_BRANCH_MESSAGE,
} from "../assetType.helper";

/**
 * DEV-112: đổi loại của 1 nhánh (CNTT <-> y tế) sẽ đổi loại mọi tài sản trong
 * đó — chỉ cho phép khi nhánh (gồm danh mục con cháu, kể cả đã xoá mềm) không
 * còn tài sản nào (kể cả tài sản đã xoá mềm). User chốt 2026-10-08.
 */
const assertBranchTypeChangeAllowed = async (
  categoryId: any,
  fromType: AssetType | undefined,
  toType: AssetType,
) => {
  if (fromType === toType) return;
  const ids = await getAllDescendantCategoryIds(categoryId);
  if (await Asset.exists({ category: { $in: ids } })) {
    const from = fromType ? `"${ASSET_TYPE_LABELS[fromType]}"` : "chưa thuộc nhánh nào";
    throw ApiError.badRequest(
      `Không thể chuyển danh mục từ nhánh ${from} sang "${ASSET_TYPE_LABELS[toType]}" vì nhánh này còn tài sản`,
    );
  }
};

/* =====================================================================
   CÂY DANH MỤC (DEV-080) — quy tắc đã chốt với user:
   - Cây nhiều cấp (hiện dùng 3 cấp: gốc CNTT/TBYT → nhóm → loại thiết bị).
   - Tài sản CHỈ gắn vào danh mục LÁ (không có danh mục con active).
   - Lọc tài sản theo 1 danh mục → gồm toàn bộ danh mục con cháu.
   Số danh mục nhỏ (vài chục) nên load toàn bộ `{_id, parentCategory}` 1 lần
   rồi duyệt trong bộ nhớ, không cần `$graphLookup`.
===================================================================== */

/** Trả về `[id, ...toàn bộ con cháu active]` — dùng cho filter `$in`. */
export const getCategoryWithDescendantIds = async (id: any) => {
  const all = await AssetCategory.find({ isActive: true })
    .select("_id parentCategory")
    .lean();

  const childrenOf = new Map<string, any[]>();
  for (const c of all) {
    if (!c.parentCategory) continue;
    const key = String(c.parentCategory);
    childrenOf.set(key, [...(childrenOf.get(key) ?? []), c._id]);
  }

  const result: any[] = [new mongoose.Types.ObjectId(String(id))];
  const visited = new Set<string>([String(id)]);
  for (let i = 0; i < result.length; i++) {
    for (const childId of childrenOf.get(String(result[i])) ?? []) {
      if (visited.has(String(childId))) continue;
      visited.add(String(childId));
      result.push(childId);
    }
  }
  return result;
};

/** Chặn gán tài sản vào danh mục nhóm (đang có danh mục con active). */
export const assertLeafCategory = async (categoryId: any) => {
  const hasChild = await AssetCategory.exists({
    parentCategory: categoryId,
    isActive: true,
  });
  if (hasChild) {
    throw ApiError.badRequest(
      "Chỉ được gán tài sản vào danh mục cấp cuối (danh mục không có danh mục con)",
    );
  }
};

/**
 * Validate `parentId` trước khi đặt làm cha của `selfId` (`selfId` rỗng khi
 * tạo mới): cha phải tồn tại/active, không tạo vòng lặp (A→B→A — trước đây
 * chỉ chặn trường hợp cha là chính nó), và KHÔNG đang chứa tài sản trực tiếp
 * (nếu không, sau khi có con nó thành danh mục nhóm mà vẫn giữ tài sản — trái
 * quy tắc "tài sản chỉ ở danh mục lá").
 */
const assertValidParent = async (parentId: any, selfId?: any) => {
  if (selfId && String(parentId) === String(selfId)) {
    throw ApiError.badRequest("Danh mục không thể là cha của chính nó");
  }

  const parent = await AssetCategory.findOne({ _id: parentId, isActive: true });
  if (!parent) {
    throw ApiError.badRequest("Danh mục cha không tồn tại");
  }

  if (selfId) {
    // Đi ngược lên từ cha mới — gặp lại chính mình tức là đang chọn 1 con
    // cháu làm cha → vòng lặp.
    const visited = new Set<string>();
    let cursor: any = parent.parentCategory;
    while (cursor && !visited.has(String(cursor))) {
      if (String(cursor) === String(selfId)) {
        throw ApiError.badRequest(
          "Không thể chọn danh mục con/cháu của chính nó làm danh mục cha",
        );
      }
      visited.add(String(cursor));
      const next = await AssetCategory.findById(cursor).select("parentCategory").lean();
      cursor = next?.parentCategory;
    }
  }

  const parentHasAssets = await Asset.exists({ category: parentId, isActive: true });
  if (parentHasAssets) {
    throw ApiError.badRequest(
      "Danh mục cha đang chứa tài sản trực tiếp — chuyển các tài sản đó sang danh mục con trước",
    );
  }
};

/**
 * 📌 CREATE ASSET CATEGORY
 */
export const createAssetCategoryService = async (
  payload: {
    code: string;
    name: string;
    parentCategory?: string;
    defaultWarrantyMonths?: number;
    assetType?: AssetType;
  },
  scopeType?: AssetType,
) => {
  const { code, parentCategory } = payload;
  // DEV-115: module theo loại — danh mục gốc mặc định thuộc loại của module (gửi loại khác -> 400),
  // danh mục con phải có cha thuộc nhánh của module.
  if (scopeType) {
    if (parentCategory) {
      const parentType = await getCategoryRootType(parentCategory);
      if (parentType !== scopeType) {
        throw ApiError.badRequest(`Danh mục cha không thuộc nhánh "${ASSET_TYPE_LABELS[scopeType]}" của module này`);
      }
    } else if (payload.assetType && payload.assetType !== scopeType) {
      throw ApiError.badRequest(`Module này chỉ tạo danh mục gốc thuộc nhánh "${ASSET_TYPE_LABELS[scopeType]}"`);
    } else {
      payload = { ...payload, assetType: scopeType };
    }
  }
  const { assetType } = payload;

  // Không check thêm isActive: giữ `code` unique TOÀN CỤC kể cả với danh
  // mục đã soft-delete — cùng cách Document đang làm với `documentCode`
  // (không dùng lại code cũ để tránh nhầm lẫn báo cáo/lịch sử).
  const existed = await AssetCategory.findOne({ code: code.toUpperCase() });
  if (existed) {
    throw ApiError.badRequest("Mã danh mục tài sản đã tồn tại");
  }

  if (parentCategory) {
    await assertValidParent(parentCategory);
    // DEV-112: danh mục con kế thừa loại của gốc, không tự chọn loại; cha phải
    // thuộc 1 nhánh.
    if (assetType) {
      throw ApiError.badRequest("Chỉ danh mục gốc mới chọn loại tài sản — danh mục con kế thừa loại của danh mục gốc");
    }
    await requireCategoryRootType(parentCategory);
  } else if (!assetType) {
    throw ApiError.badRequest("Danh mục gốc phải chọn loại tài sản (Thiết bị CNTT hoặc Thiết bị y tế)");
  }

  const category = await AssetCategory.create(payload);
  return category;
};

/**
 * 📌 GET ALL ASSET CATEGORIES
 */
export const getAllAssetCategoriesService = async (query: any, scopeType?: AssetType) => {
  const { keyword, page = 1, limit = 10, isActive, group, level } = query;

  // ⚠️ SỬA (Asset Categories UI, 2026-09-09): trước đây `filter.isActive`
  // HARD-CODE `true`, không đọc query — không ai liệt kê lại được danh mục
  // đã xoá mềm để khôi phục qua `PATCH /:id/restore`. Đọc đúng biến `isActive`
  // đã destructure (qua `QueryAssetCategoryDTO`, boolean hoặc `undefined`),
  // mặc định `true` CHỈ khi client không truyền field này — cùng pattern đã
  // sửa ở `getAllAssetsService` (DEV-035).
  const filter: any = { isActive: isActive === undefined ? true : isActive };

  // DEV-010/IMP-015 (SEC-36/RV06-02): escape trước khi đưa vào $regex.
  if (keyword) {
    const safeKeyword = escapeRegex(keyword);
    filter.$or = [
      { code: { $regex: safeKeyword, $options: "i" } },
      { name: { $regex: safeKeyword, $options: "i" } },
    ];
  }

  // DEV-081: lọc theo cây (trang Danh mục tài sản chỉ liệt kê danh mục con,
  // có bộ lọc theo nhóm). Gộp các điều kiện `_id` qua `$and` vì có thể cùng
  // lúc có `$in` (nhánh nhóm) và `$in/$nin` (lá/nhóm).
  const idConditions: any[] = [];
  // DEV-115: module theo loại chỉ liệt kê danh mục thuộc các nhánh gốc của loại đó.
  if (scopeType) idConditions.push({ _id: { $in: await getBranchCategoryIds(scopeType) } });
  if (group) {
    const branchIds = await getCategoryWithDescendantIds(group);
    idConditions.push({ _id: { $in: branchIds.filter((id) => String(id) !== String(group)) } });
  }
  if (level) {
    // Danh mục nhóm = đang là cha của ít nhất 1 danh mục active.
    const parentIds = await AssetCategory.distinct("parentCategory", {
      isActive: true,
      parentCategory: { $exists: true, $ne: null },
    });
    idConditions.push({ _id: level === "group" ? { $in: parentIds } : { $nin: parentIds } });
  }
  if (idConditions.length) filter.$and = idConditions;

  const pageNumber = Math.max(parseInt(page, 10), 1);
  const pageSize = Math.max(parseInt(limit, 10), 1);
  const skip = (pageNumber - 1) * pageSize;

  const [categories, total] = await Promise.all([
    AssetCategory.find(filter)
      .populate("parentCategory", "code name")
      .sort({ code: 1 })
      .skip(skip)
      .limit(pageSize),
    AssetCategory.countDocuments(filter),
  ]);

  return {
    data: categories,
    pagination: {
      page: pageNumber,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

/**
 * 📌 GET ASSET CATEGORY BY ID
 */
export const getAssetCategoryByIdService = async (id: any) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("ID danh mục không hợp lệ");
  }

  const category = await AssetCategory.findOne({
    _id: id,
    isActive: true,
  }).populate("parentCategory", "code name");

  if (!category) {
    throw ApiError.notFound("Không tìm thấy danh mục tài sản");
  }

  return category;
};

/**
 * 📌 UPDATE ASSET CATEGORY
 */
export const updateAssetCategoryService = async (id: any, payload: any, scopeType?: AssetType) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("ID danh mục không hợp lệ");
  }

  const safePayload = pickWhitelisted(
    payload,
    ASSET_CATEGORY_UPDATE_WHITELIST,
  );

  // DEV-115: module theo loại không cho chuyển danh mục sang nhánh của loại khác.
  if (scopeType) {
    if (safePayload.assetType && safePayload.assetType !== scopeType) {
      throw ApiError.badRequest(`Module này không đổi danh mục sang nhánh "${ASSET_TYPE_LABELS[safePayload.assetType as AssetType]}"`);
    }
    if (safePayload.parentCategory) {
      const parentType = await getCategoryRootType(safePayload.parentCategory);
      if (parentType !== scopeType) {
        throw ApiError.badRequest(`Danh mục cha không thuộc nhánh "${ASSET_TYPE_LABELS[scopeType]}" của module này`);
      }
    } else if (safePayload.parentCategory === null && !safePayload.assetType) {
      // Gỡ cha -> thành danh mục gốc: mặc định mang loại của module.
      safePayload.assetType = scopeType;
    }
  }

  if (safePayload.parentCategory) {
    await assertValidParent(safePayload.parentCategory, id);
  }

  // DEV-112: loại tài sản chỉ đặt trên danh mục gốc; đổi cha/đổi loại không
  // được làm đổi loại của tài sản đang có trong nhánh.
  const existing = await AssetCategory.findOne({ _id: id, isActive: true });
  if (!existing) {
    throw ApiError.notFound("Không tìm thấy danh mục tài sản");
  }
  const nextParent =
    "parentCategory" in safePayload ? safePayload.parentCategory : existing.parentCategory;
  let nextType: AssetType;
  if (nextParent) {
    if (safePayload.assetType) {
      throw ApiError.badRequest("Chỉ danh mục gốc mới chọn loại tài sản — danh mục con kế thừa loại của danh mục gốc");
    }
    nextType = await requireCategoryRootType(nextParent);
  } else {
    const chosen = safePayload.assetType ?? existing.assetType;
    if (!chosen) {
      throw ApiError.badRequest("Danh mục gốc phải chọn loại tài sản (Thiết bị CNTT hoặc Thiết bị y tế)");
    }
    nextType = chosen;
  }
  await assertBranchTypeChangeAllowed(id, await getCategoryRootType(id), nextType);

  // DEV-080: `parentCategory: null` = gỡ khỏi danh mục cha (đưa lên cấp gốc).
  // Trước đây DTO không nhận `null` và FE gửi `undefined` khi chọn "Không có"
  // → một khi đã gán cha thì KHÔNG gỡ ra được qua UI. `$unset` thay vì ghi
  // `null` để document giữ đúng shape "không có field" như danh mục gốc tạo mới.
  const update: any = { ...safePayload };
  delete update.assetType;
  const unset: Record<string, ""> = {};
  if (safePayload.parentCategory === null) {
    delete update.parentCategory;
    unset.parentCategory = "";
  }
  // DEV-112: gốc lưu loại; danh mục con không lưu (kế thừa).
  if (nextParent) {
    unset.assetType = "";
  } else {
    update.assetType = nextType;
  }
  if (Object.keys(unset).length) update.$unset = unset;

  const category = await AssetCategory.findOneAndUpdate(
    { _id: id, isActive: true },
    update,
    { new: true },
  );

  if (!category) {
    throw ApiError.notFound("Không tìm thấy danh mục tài sản");
  }

  return category;
};

/**
 * 📌 DELETE ASSET CATEGORY (soft delete)
 *
 * Đổi từ hard-delete (`deleteOne`) sang soft-delete để ĐỒNG BỘ với
 * `deleteAssetService` — và quan trọng hơn: để có cái để REVERT lại nếu
 * xoá nhầm, thay vì mất vĩnh viễn ngay. Muốn xoá hẳn, dùng
 * `hardDeleteAssetCategoryService` (yêu cầu đã soft-delete trước).
 */
export const deleteAssetCategoryService = async (id: any, userId?: any) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("ID danh mục không hợp lệ");
  }

  const category = await AssetCategory.findOne({ _id: id, isActive: true });
  if (!category) {
    throw ApiError.notFound("Không tìm thấy danh mục tài sản");
  }

  // ✅ Chặn xoá danh mục đang có tài sản tham chiếu
  const assetExists = await Asset.exists({ category: id, isActive: true });
  if (assetExists) {
    throw ApiError.badRequest(
      "Không thể xoá danh mục vì vẫn còn tài sản thuộc danh mục này",
    );
  }

  // ✅ Chặn xoá danh mục đang là cha của danh mục con khác (còn active)
  const childExists = await AssetCategory.exists({
    parentCategory: id,
    isActive: true,
  });
  if (childExists) {
    throw ApiError.badRequest(
      "Không thể xoá danh mục vì vẫn còn danh mục con thuộc danh mục này",
    );
  }

  category.isActive = false;
  category.deletedAt = new Date();
  category.deletedBy = userId;
  await category.save();

  return true;
};

/**
 * 📌 BULK DELETE ASSET CATEGORY (xoá mềm hàng loạt — DEV-060, 2026-09-16)
 * Lưu ý: nếu 1 batch chứa cả danh mục cha VÀ con của nó, xoá cha có thể
 * fail (còn con active) trong khi con xoá thành công — kết quả trả về nêu
 * rõ id nào fail kèm lý do, user tự xoá lại cha sau khi con đã bị xoá.
 */
export const bulkDeleteAssetCategoryService = async (ids: string[], userId?: any, scopeType?: AssetType) => {
  return runBulkDelete(ids, async (id) => {
    if (scopeType) await assertCategoryOfType(id, scopeType);
    return deleteAssetCategoryService(id, userId);
  });
};

/**
 * 📌 HARD DELETE ASSET CATEGORY (xoá vĩnh viễn)
 *
 * Cùng nguyên tắc 2 bước như `hardDeleteAssetService`: chỉ hard-delete
 * được danh mục ĐÃ soft-delete trước đó (`isActive: false`).
 */
export const hardDeleteAssetCategoryService = async (id: any) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("ID danh mục không hợp lệ");
  }

  const category = await AssetCategory.findById(id);
  if (!category) {
    throw ApiError.notFound("Không tìm thấy danh mục tài sản");
  }

  if (category.isActive) {
    throw ApiError.badRequest(
      "Chỉ có thể xoá vĩnh viễn danh mục đã được xoá mềm trước đó — vui lòng gọi xoá thường (soft delete) trước",
    );
  }

  // DEV-152 (L5-05a): kể cả tài sản / danh mục con ĐÃ xoá mềm đều phải hết trước khi xoá vĩnh viễn — nếu không khôi phục chúng sẽ trỏ vào danh mục không còn.
  const [assetRef, childRef] = await Promise.all([
    Asset.exists({ category: id }),
    AssetCategory.exists({ parentCategory: id }),
  ]);
  if (assetRef) {
    throw ApiError.badRequest("Không thể xoá vĩnh viễn danh mục vì vẫn còn tài sản (kể cả đã xoá mềm) thuộc danh mục này");
  }
  if (childRef) {
    throw ApiError.badRequest("Không thể xoá vĩnh viễn danh mục vì vẫn còn danh mục con (kể cả đã xoá mềm)");
  }

  await AssetCategory.deleteOne({ _id: id });
  return true;
};

/**
 * 📌 RESTORE ASSET CATEGORY — khôi phục danh mục đã soft-delete
 */
export const restoreAssetCategoryService = async (id: any) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("ID danh mục không hợp lệ");
  }

  const category = await AssetCategory.findById(id);
  if (!category) {
    throw ApiError.notFound("Không tìm thấy danh mục tài sản");
  }

  if (category.isActive) {
    throw ApiError.badRequest("Danh mục này chưa bị xoá");
  }
  // DEV-112: danh mục chưa thuộc nhánh nào (vd danh mục gốc cũ không có loại)
  // không được kích hoạt lại.
  if (!(await getCategoryRootType(id))) {
    throw ApiError.badRequest(`Không thể khôi phục: ${UNTYPED_BRANCH_MESSAGE}`);
  }

  category.isActive = true;
  category.deletedAt = undefined;
  category.deletedBy = undefined;
  await category.save();

  return category;
};

/**
 * 📌 BULK RESTORE ASSET CATEGORY (khôi phục hàng loạt — DEV-062, 2026-09-17)
 */
export const bulkRestoreAssetCategoryService = async (ids: string[], scopeType?: AssetType) => {
  return runBulkDelete(
    ids,
    async (id) => {
      if (scopeType) await assertCategoryOfType(id, scopeType);
      return restoreAssetCategoryService(id);
    },
    "Khôi phục thất bại",
  );
};
