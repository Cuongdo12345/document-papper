import { describe, expect, it } from "vitest";
import { cleanSignerName, departmentLineFromOcr, matchDepartment, normalizeVi, signerNameFromOcr, type DepartmentRef, type OcrLine } from "../scanText";

/** Dòng OCR giả lập: mỗi từ độ tin cậy 90, x tăng dần. */
const line = (text: string, confidence = 90): OcrLine => ({
  text,
  confidence,
  words: text.split(/\s+/).filter(Boolean).map((t, i) => ({ text: t, confidence, x0: i * 50 })),
});

const DEPARTMENTS: DepartmentRef[] = [
  { _id: "vltl", code: "KVLTL - PHCN", name: "Khoa Vật lý trị liệu - Phục hồi chức năng" },
  { _id: "tckt", code: "PTCKT", name: "Phòng Tài Chính Kế Toán" },
  { _id: "ngth", code: "NGTH", name: "Khoa Ngoại tổng hợp" },
  { _id: "kcc", code: "KCC - DS", name: "Khoa Châm cứu - Dưỡng sinh" },
  { _id: "kntm", code: "KNTM - LH", name: "Khoa Nội tim mạch - Lão học" },
  { _id: "kd", code: "KD", name: "Khoa Dược" },
  { _id: "cntt", code: "CNTT", name: "Phòng Công nghệ thông tin" },
  { _id: "khth", code: "PKHTH-VTTBYT", name: "Phòng Kế hoạch tổng hợp - Vật tư thiết bị y tế" },
  { _id: "kbdk", code: "KBĐK - HSCC", name: "Khoa Bệnh đa khoa - Hồi sức cấp cứu" },
];

describe("departmentLineFromOcr", () => {
  it("lấy dòng ngay dưới dòng bệnh viện, bỏ cột quốc hiệu bên phải", () => {
    expect(departmentLineFromOcr([line("BỆNH VIỆN YHCT&PHCN CỘNG HÒA XÃ"), line("KHOA VLTL- PHCN Độc l"), line("Khánh Hoà,")])).toBe("KHOA VLTL- PHCN");
    expect(departmentLineFromOcr([line("BỆNH VIỆN YHCT&PHCN CỌNG HÒA XÃ H"), line("KHOA: NỘI TIM MẠCH LÃO HỌC Độc lập")])).toBe("KHOA: NỘI TIM MẠCH LÃO HỌC");
  });

  it("bỏ nhiễu đứng trước tiền tố và dòng rác phía trên", () => {
    expect(departmentLineFromOcr([line("TA"), line("A4 BỆNH VIÊN YHCT&PHCN CỘNG HÒA XÃ H"), line('" - PHÒNG TCKT Độc lập')])).toBe("PHÒNG TCKT");
    expect(departmentLineFromOcr([line("BỆNH VIỆN YHCT&PHCN CỘNG HÒA XÃ"), line("_PHÒNG TCKT Độc Ì")])).toBe("PHÒNG TCKT");
  });

  it("không có dòng bệnh viện thì tìm dòng bắt đầu bằng KHOA/PHÒNG; không có gì thì null", () => {
    expect(departmentLineFromOcr([line("KHOA DƯỢC Độc lập")])).toBe("KHOA DƯỢC");
    expect(departmentLineFromOcr([line("GIẤY ĐỀ XUẤT THAY MỰC"), line("Kính gửi:")])).toBeNull();
    expect(departmentLineFromOcr([])).toBeNull();
  });
});

describe("matchDepartment", () => {
  const id = (text: string) => matchDepartment(text, DEPARTMENTS)?.department._id ?? null;

  it("khớp các dòng đọc được từ scan thật (viết tắt theo mã, theo tên, có lỗi OCR nhẹ)", () => {
    expect(id("KHOA VLTL- PHCN")).toBe("vltl"); // mã bỏ chữ K đầu
    expect(id("PHÒNG TCKT")).toBe("tckt"); // mã bỏ chữ P đầu
    expect(id("KHOA KBĐK - HSCC")).toBe("kbdk");
    expect(id("KHOA NGOẠI TH")).toBe("ngth"); // từ đầu + chữ cái đầu các từ sau
    expect(id("KHOA CHÂM CỨU DƯỠNG SINH")).toBe("kcc");
    expect(id("KHOA CHÁẢM CỨU DƯỠNG SINH")).toBe("kcc"); // OCR sai dấu
    expect(id("KHOA: NỘI TIM MẠCH LÃO HỌC")).toBe("kntm");
    expect(id("KHOA DƯỢC")).toBe("kd");
  });

  it("không đoán bừa: khoa không có trong danh sách hoặc rác → null", () => {
    expect(id("KHOA: NỘI CƠ XƯƠNG KHỚP")).toBeNull();
    expect(id("KHO^ ?")).toBeNull();
    expect(id("")).toBeNull();
    expect(matchDepartment("KHOA DƯỢC", [])).toBeNull();
  });

  it("hai khoa giống nhau như nhau thì không chọn (người dùng tự chọn)", () => {
    const twins: DepartmentRef[] = [
      { _id: "a", code: "KNOI1", name: "Khoa Nội A" },
      { _id: "b", code: "KNOI2", name: "Khoa Nội A" },
    ];
    expect(matchDepartment("KHOA NỘI A", twins)).toBeNull();
  });
});

describe("cleanSignerName", () => {
  it("bỏ chức danh in trước tên", () => {
    expect(cleanSignerName("BS CKI. Lê Thị Kim Quý")).toBe("Lê Thị Kim Quý");
    expect(cleanSignerName("CN. Hồ Thị Thu Lan")).toBe("Hồ Thị Thu Lan");
    expect(cleanSignerName("ThS.BS. Nguyễn Ngọc Vương")).toBe("Nguyễn Ngọc Vương");
    expect(cleanSignerName("DS Nguyễn Thị Thúy Ngọc")).toBe("Nguyễn Thị Thúy Ngọc");
  });

  it("giữ chữ lót viết tắt và bỏ ký tự nhiễu", () => {
    expect(cleanSignerName("Nguyễn Thị Nữ Thúy")).toBe("Nguyễn Thị Nữ Thúy");
    expect(cleanSignerName("| CN. Hồ Thị Thu Lan _")).toBe("Hồ Thị Thu Lan");
  });

  it("không ra dạng tên người → chuỗi rỗng", () => {
    expect(cleanSignerName("")).toBe("");
    expect(cleanSignerName("Quý")).toBe("");
    expect(cleanSignerName("1234 5678")).toBe("");
  });
});

describe("signerNameFromOcr", () => {
  it("lấy dòng tên thấp nhất đủ tin cậy, bỏ nhiễu của nét ký phía trên", () => {
    const guess = signerNameFromOcr([line("~ 7 vư"), line("ơ Ả", 20), line("BS CKI. Lê Thị Kim Quý", 88)]);
    expect(guess?.name).toBe("Lê Thị Kim Quý");
  });

  it("dòng thấp nhất độ tin cậy thấp thì bỏ qua, không có dòng nào đủ tin cậy → null", () => {
    expect(signerNameFromOcr([line("CN. Hồ Thị Thu Lan", 85), line("xx yy", 30)])?.name).toBe("Hồ Thị Thu Lan");
    expect(signerNameFromOcr([line("Đỗ Mạnh Cường", 40)])).toBeNull();
    expect(signerNameFromOcr([])).toBeNull();
  });

  it("tên quá ngắn (hay là đọc thiếu chữ) chỉ nhận khi độ tin cậy rất cao", () => {
    expect(signerNameFromOcr([line("Trần Sen", 80)])).toBeNull();
    expect(signerNameFromOcr([line("Trần Sen", 93)])?.name).toBe("Trần Sen");
  });

  it("loại từ có dấu/ký tự không phải tiếng Việt do OCR đọc nhầm nét ký", () => {
    expect(cleanSignerName("Ñộ Nguyễn Thị Thùy Trang")).toBe("Nguyễn Thị Thùy Trang");
    expect(cleanSignerName("Šá Hồ Thị Thu Lan")).toBe("Hồ Thị Thu Lan");
  });
});

describe("normalizeVi", () => {
  it("bỏ dấu, khoảng trắng, gạch nối; Đ→D", () => {
    expect(normalizeVi("KBĐK - HSCC")).toBe("KBDKHSCC");
    expect(normalizeVi("Nội tim mạch")).toBe("NOITIMMACH");
  });
});
