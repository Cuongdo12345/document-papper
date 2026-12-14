/**
 * Điểm vào chung của module Excel (DEV-144 đợt 2: tách file 1.180 dòng theo trách nhiệm).
 * Controller và test vẫn import từ đây; code nằm ở các file bên cạnh:
 *   - excel.format.ts          — màu/viền/font dùng chung cho file xuất + file mẫu
 *   - excelExport.service.ts   — xuất giấy đề xuất ra Excel
 *   - excelTemplate.service.ts — file mẫu nhập (3 sheet + hướng dẫn)
 *   - excelImport.service.ts   — nhập giấy đề xuất + lịch sử nhập
 *   - departmentSync.service.ts — tạo khoa/phòng từ file Excel
 */
export { exportDocumentsExcelPRO } from "./excelExport.service";
export { getImportExcelTemplate } from "./excelTemplate.service";
export { importDocumentsExcel, proposalImportSkipReason, listImportHistory } from "./excelImport.service";
export type { ImportOptions, ImportActor } from "./excelImport.service";
export { syncDepartmentFromExcel } from "./departmentSync.service";
export type { DepartmentSyncItem, DepartmentSyncOptions } from "./departmentSync.service";
