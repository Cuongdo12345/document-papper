// DEV-149 (L2-01) — `loadDocument` gắn `pendingApproverRole` / `workflowParticipantRole` cho ABAC xem chi tiết tài liệu.
// Bước quy trình đặt `sameDepartment` (trưởng khoa) chỉ được tính khi người gọi CÙNG khoa với tài liệu; bước liên khoa
// (Vật tư-TTB, Ban giám đốc) tính như cũ.
import { loadDocument } from "../loadDocument.middleware";
import { Document } from "../../models/documents/document.model";
import WorkflowInstance from "../../models/documents/workflowInstance.model";

jest.mock("../../models/documents/document.model", () => ({ Document: { findOne: jest.fn() } }));
jest.mock("../../models/documents/workflowInstance.model", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), find: jest.fn() },
}));

const mockedDocument = Document as unknown as { findOne: jest.Mock };
const mockedWorkflow = WorkflowInstance as unknown as { findOne: jest.Mock; find: jest.Mock };

const run = async (callerDepartment: string, steps: any[], currentStep = 0) => {
  const document: any = { _id: "doc1", department: "deptA" };
  mockedDocument.findOne.mockResolvedValue(document);
  mockedWorkflow.findOne.mockReturnValue({ sort: jest.fn().mockResolvedValue({ steps, currentStep }) });
  mockedWorkflow.find.mockReturnValue({ select: jest.fn().mockResolvedValue([{ steps }]) });

  const req: any = { params: { id: "doc1" }, user: { department: callerDepartment, role: { name: "TRUONG_KHOA" } } };
  const next = jest.fn();
  await loadDocument(req, {} as any, next);
  expect(next).toHaveBeenCalledWith();
  return req.resource;
};

describe("loadDocument — bước 'cùng khoa'", () => {
  const sameDeptStep = { role: "TRUONG_KHOA", sameDepartment: true };

  it("trưởng khoa KHÁC khoa: không được tính là người duyệt hiện tại / role tham gia", async () => {
    const resource = await run("deptB", [sameDeptStep]);
    expect(resource.pendingApproverRole).toBeNull();
    expect(resource.workflowParticipantRole).toBeNull();
  });

  it("trưởng khoa CÙNG khoa: được tính", async () => {
    const resource = await run("deptA", [sameDeptStep]);
    expect(resource.pendingApproverRole).toBe("TRUONG_KHOA");
    expect(resource.workflowParticipantRole).toBe("TRUONG_KHOA");
  });

  it("bước không có cờ (mẫu cũ / role liên khoa): tính cho mọi khoa như trước", async () => {
    const resource = await run("deptB", [{ role: "TRUONG_KHOA" }]);
    expect(resource.pendingApproverRole).toBe("TRUONG_KHOA");
    expect(resource.workflowParticipantRole).toBe("TRUONG_KHOA");
  });

  it("người gọi không có khoa: bước 'cùng khoa' không được tính (fail-closed)", async () => {
    const resource = await run(undefined as any, [sameDeptStep]);
    expect(resource.pendingApproverRole).toBeNull();
    expect(resource.workflowParticipantRole).toBeNull();
  });
});
