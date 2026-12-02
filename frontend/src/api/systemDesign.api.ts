import type { AxiosResponse } from "axios";
import { axiosInstance } from "@/api/axios";
import type { DataFlowDoc, SystemDesignData } from "@/types/systemDesign.types";

/** DEV-073 — `GET /api/system-design` (permission `SYSTEM_DESIGN_VIEW`), data = object đơn, không pagination. */
export function getSystemDesign(): Promise<AxiosResponse<{ success: boolean; data: SystemDesignData }>> {
  return axiosInstance.get("/system-design");
}

/** DEV-124 — `GET /api/system-design/data-flows` (permission `SYSTEM_DESIGN_VIEW`), 404 nếu bản chạy không có `docs/`. */
export function getDataFlowDoc(): Promise<AxiosResponse<{ success: boolean; data: DataFlowDoc }>> {
  return axiosInstance.get("/system-design/data-flows");
}
