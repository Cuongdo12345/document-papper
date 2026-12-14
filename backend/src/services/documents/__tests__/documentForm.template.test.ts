// [DEV-125] Test nội dung trang 1 theo mẫu giấy thật (7 mẫu user gửi 2026-12-02).
// Hàm thuần — không cần mock pdfmake/DB. Kiểm câu chữ in ra, không kiểm toạ độ.
import {
  buildFormContent,
  buildPaperModel,
  formatVnDateParts,
  getInspectedDevices,
  getProposalRows,
  isDepartmentReport,
  reportLocationFromDepartment,
  reportRepresentativeFromDepartment,
  unitDisplayName,
} from "../documentForm.template";
import { allowedSignatureSlots, isPrintedAsKhth, printedSignatureSlots } from "../../../shared/constants/documentForms";

/** Gom mọi chuỗi `text` trong cây nội dung pdfmake (theo thứ tự xuất hiện). */
function collectText(node: any): string[] {
  if (node == null) return [];
  if (typeof node === "string") return [node];
  if (Array.isArray(node)) return node.flatMap(collectText);
  if (typeof node === "object") {
    const own = typeof node.text === "string" ? [node.text] : Array.isArray(node.text) ? collectText(node.text) : [];
    return [
      ...own,
      ...collectText(node.stack),
      ...collectText(node.columns),
      ...(node.table ? collectText(node.table.body) : []),
    ];
  }
  return [];
}

const TCKT = { name: "Phòng Tài Chính Kế Toán", code: "PTCKT", shortName: "Phòng TCKT" };
const CNTT = { name: "Phòng Công nghệ thông tin", code: "CNTT", shortName: "Bộ phận công nghệ thông tin" };
const KHTH = { name: "Phòng Kế Hoạch Tổng Hợp - Vật Tư Thiết Bị Y Tế", code: "PKHTH - VTTBYT", shortName: "Phòng KHTH-VTTBYT" };

describe("documentForm.template", () => {
  describe("getProposalRows — đọc mọi dạng meta đã có trong DB", () => {
    it("dạng items (từ Excel/web)", () => {
      expect(getProposalRows({ items: [{ deviceName: "Máy in", quantity: 2, unitPrice: 0, note: "Hết mực" }] })).toEqual([
        { name: "Máy in", quantity: 2, note: "Hết mực" },
      ]);
    });

    it("dạng cũ {issue} của giấy sửa chữa: tên thiết bị lấy từ tài sản liên quan", () => {
      expect(getProposalRows({ issue: "Không lên nguồn" }, "Máy tính Dell")).toEqual([
        { name: "Máy tính Dell", quantity: 1, note: "Không lên nguồn" },
      ]);
    });

    it("dạng cũ {printerModel, quantity} của giấy thay mực", () => {
      expect(getProposalRows({ printerModel: "Canon 2900", quantity: 3, unitPrice: 1 })).toEqual([
        { name: "Canon 2900", quantity: 3, note: "" },
      ]);
    });

    it("meta rỗng → không có dòng", () => {
      expect(getProposalRows({})).toEqual([]);
      expect(getProposalRows(undefined)).toEqual([]);
    });
  });

  describe("getInspectedDevices", () => {
    it("ưu tiên inspectedDevices của biên bản", () => {
      expect(getInspectedDevices({ inspectedDevices: ["Máy tính", " "] }, { items: [{ deviceName: "Khác" }] })).toEqual(["Máy tính"]);
    });

    it("biên bản cũ (từ Excel) không có thì lấy từ giấy đề xuất được tham chiếu", () => {
      expect(getInspectedDevices({ inspectionResult: "Drum" }, { items: [{ deviceName: "Máy in Canon" }] })).toEqual(["Máy in Canon"]);
    });
  });

  describe("tiện ích", () => {
    it("formatVnDateParts theo giờ Việt Nam (UTC 17:30 = sáng hôm sau ở VN)", () => {
      expect(formatVnDateParts("2026-07-14T17:30:00Z")).toEqual({ day: "15", month: "07", year: "2026" });
      expect(formatVnDateParts(null)).toBeNull();
      expect(formatVnDateParts("không phải ngày")).toBeNull();
    });

    it("unitDisplayName: tên viết tắt, không có thì tên đầy đủ", () => {
      expect(unitDisplayName(TCKT)).toBe("Phòng TCKT");
      expect(unitDisplayName({ name: "Phòng Điều Dưỡng" })).toBe("Phòng Điều Dưỡng");
    });

    it("reportLocationFromDepartment (DEV-134): giữ nguyên chữ hoa Phòng/Khoa/Bộ phận, giữ nguyên mã viết tắt", () => {
      expect(reportLocationFromDepartment(TCKT)).toBe("Phòng TCKT");
      expect(reportLocationFromDepartment(KHTH)).toBe("Phòng KHTH-VTTBYT");
      expect(reportLocationFromDepartment({ name: "Khoa Khám bệnh", shortName: "Khoa KBĐK-HSCC" })).toBe("Khoa KBĐK-HSCC");
      expect(reportLocationFromDepartment(CNTT)).toBe("Bộ phận công nghệ thông tin");
      // Không có tên viết tắt → tên đầy đủ; tên không bắt đầu bằng Phòng/Khoa thì giữ nguyên chữ hoa.
      expect(reportLocationFromDepartment({ name: "Phòng Điều Dưỡng" })).toBe("Phòng Điều Dưỡng");
      expect(reportLocationFromDepartment({ name: "KHTH" })).toBe("KHTH");
      expect(reportLocationFromDepartment({ name: "Phòngban" })).toBe("Phòngban");
    });

    it("reportLocationFromDepartment: thiếu khoa/tên → rỗng, không bịa", () => {
      expect(reportLocationFromDepartment(null)).toBe("");
      expect(reportLocationFromDepartment(undefined)).toBe("");
      expect(reportLocationFromDepartment({})).toBe("");
    });

    it("isPrintedAsKhth: KHTH-VTTBYT và CNTT (bỏ qua khoảng trắng, hoa thường)", () => {
      expect(isPrintedAsKhth("PKHTH - VTTBYT")).toBe(true);
      expect(isPrintedAsKhth("cntt")).toBe(true);
      expect(isPrintedAsKhth("PTCKT")).toBe(false);
      expect(isPrintedAsKhth(undefined)).toBe(false);
    });
  });

  describe("buildFormContent — khuôn A (giấy đề xuất)", () => {
    it("giấy báo sửa chữa của khoa/phòng: đầu trang tên viết tắt, câu dẫn, bảng, 3 ô ký", () => {
      const texts = collectText(
        buildFormContent({
          subType: "PROPOSE_REPAIR",
          createdAt: "2026-08-27T03:00:00Z",
          department: TCKT,
          meta: { items: [{ deviceName: "Máy tính", quantity: 1, note: "Hỏng nguồn" }] },
        }),
      );
      expect(texts).toEqual(
        expect.arrayContaining([
          "BỆNH VIỆN YHCT&PHCNKH",
          "PHÒNG TCKT",
          "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM",
          "Độc lập - Tự do - Hạnh phúc",
          "Khánh Hoà, ngày 27 tháng 08 năm 2026",
          "GIẤY BÁO SỬA CHỮA THIẾT BỊ",
          "Kính gửi:",
          "- Giám đốc Bệnh viện;",
          "- Phòng KHTH-VTTBYT.",
          "Phòng TCKT báo phòng KHTH-VTTBYT xem xét sửa chữa thiết bị sau:",
          "Tình trạng",
          "Máy tính",
          "Hỏng nguồn",
          "P.Trưởng khoa/phòng",
          "Người lập",
        ]),
      );
    });

    it("giấy của Bộ phận CNTT: đầu trang PHÒNG KHTH-VTTBYT, chỉ 2 ô ký", () => {
      const texts = collectText(
        buildFormContent({
          subType: "PROPOSE_INK",
          createdAt: "2026-07-16T03:00:00Z",
          department: CNTT,
          meta: { items: [{ deviceName: "Mực sạc", quantity: 1, note: "Hết mực" }] },
        }),
      );
      expect(texts).toContain("PHÒNG KHTH-VTTBYT");
      expect(texts).toContain("GIẤY ĐỀ XUẤT THAY MỰC");
      expect(texts).toContain("Bộ phận công nghệ thông tin báo phòng KHTH-VTTBYT xem xét sạc mực thiết bị sau:");
      expect(texts).not.toContain("P.Trưởng khoa/phòng");
      expect(texts).toContain("Người lập");
    });

    it("giấy của chính Phòng KHTH-VTTBYT cũng chỉ 2 ô ký", () => {
      const texts = collectText(buildFormContent({ subType: "PROPOSE_REPAIR", department: KHTH, meta: {} }));
      expect(texts).not.toContain("P.Trưởng khoa/phòng");
    });

    it("giấy dự trù: cột 4 là 'Ghi chú', câu dẫn không có 'báo phòng'", () => {
      const texts = collectText(
        buildFormContent({
          subType: "PROPOSE_PROCUREMENT",
          department: { name: "Phòng Điều Dưỡng", code: "PĐD" },
          meta: { items: [{ deviceName: "Switch TP-Link", quantity: 1 }] },
        }),
      );
      expect(texts).toContain("GIẤY ĐỀ XUẤT DỰ TRÙ");
      expect(texts).toContain("PHÒNG ĐIỀU DƯỠNG");
      expect(texts).toContain("Phòng Điều Dưỡng xem xét dự trù mua thêm các thiết bị sau:");
      expect(texts).toContain("Ghi chú");
    });

    it("reportingUnit (người lập gõ) thay cho tên khoa trong câu dẫn", () => {
      const texts = collectText(
        buildFormContent({ subType: "PROPOSE_REPAIR", department: TCKT, meta: { reportingUnit: "Tổ kế toán", items: [] } }),
      );
      expect(texts).toContain("Tổ kế toán báo phòng KHTH-VTTBYT xem xét sửa chữa thiết bị sau:");
    });

    it("không in giá tiền lên trang mẫu giấy", () => {
      const texts = collectText(
        buildFormContent({
          subType: "PROPOSE_INK",
          department: TCKT,
          meta: { items: [{ deviceName: "Máy in", quantity: 2, unitPrice: 150000, totalPrice: 300000 }], totalAmount: 300000 },
        }),
      );
      expect(texts.join(" ")).not.toMatch(/150|300\.000|Đơn giá|Thành tiền/);
    });
  });

  describe("buildFormContent — khuôn B (biên bản)", () => {
    const meta = {
      location: "phòng TCKT",
      participants: [
        { salutation: "Bà", fullName: "Nguyễn Thị Nữ Thúy", position: "phòng TCKT" },
        { salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" },
      ],
      inspectedDevices: ["Máy tính"],
      inspectionResult: "Hỏng và thay thế linh kiện Mainboard máy tính",
      remedy: "Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị",
    };

    it("biên bản kiểm tra hư hỏng: đúng câu chữ mẫu, 2 ô ký", () => {
      const texts = collectText(
        buildFormContent({ subType: "CHECK_DAMAGE", createdAt: "2026-01-01T03:00:00Z", department: TCKT, meta }),
      );
      expect(texts).toEqual(
        expect.arrayContaining([
          "PHÒNG KHTH - VTTBYT",
          "BIÊN BẢN",
          "Kiểm tra tình trạng hư hỏng của trang thiết bị",
          "Hôm nay, ngày 01 tháng 01 năm 2026, tại phòng TCKT gồm:",
          "- Bà Nguyễn Thị Nữ Thúy - phòng TCKT",
          "- Ông Đỗ Mạnh Cường - nhân viên phòng KHTH - VTTBYT tiến hành kiểm tra tình trạng hư hỏng của các thiết bị sau:",
          "Tên thiết bị:",
          "- Máy tính",
          "Kết quả kiểm tra: Hỏng và thay thế linh kiện Mainboard máy tính",
          "Hướng khắc phục: Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị",
          "Biên bản này được lập thành 2 bản và lưu 1 bản ở phòng Kế hoạch tổng hợp - Vật tư thiết bị y tế.",
          "NGƯỜI SỬ DỤNG",
          "NGƯỜI KIỂM TRA",
        ]),
      );
    });

    it("biên bản xác nhận tình trạng của khoa/phòng: dùng mẫu chữ của khoa (Kiểm tra tình trạng hư hỏng…, DEV-141), đủ 2 ô ký; đầu trang luôn KHTH-VTTBYT", () => {
      const texts = collectText(buildFormContent({ subType: "CONFIRM_STATUS", department: TCKT, meta }));
      expect(texts).toContain("Kiểm tra tình trạng hư hỏng của trang thiết bị");
      expect(texts).not.toContain("Xác nhận tình trạng của thiết bị");
      expect(texts).toContain("PHÒNG KHTH - VTTBYT");
      expect(texts).not.toContain("PHÒNG TCKT");
      expect(texts).toContain("NGƯỜI SỬ DỤNG");
      expect(texts).toContain("NGƯỜI KIỂM TRA");
    });

    it("biên bản xác nhận tình trạng của Phòng KHTH-VTTBYT: chỉ ô ký Người kiểm tra (giữ nguyên mẫu)", () => {
      const texts = collectText(buildFormContent({ subType: "CONFIRM_STATUS", department: KHTH, meta }));
      expect(texts).not.toContain("NGƯỜI SỬ DỤNG");
      expect(texts).toContain("NGƯỜI KIỂM TRA");
    });

    it("biên bản cũ thiếu trường: in dòng chấm để điền tay, thiết bị lấy từ giấy đề xuất", () => {
      const texts = collectText(
        buildFormContent({
          subType: "CHECK_DAMAGE",
          createdAt: null,
          department: TCKT,
          meta: { inspectionResult: "Drum 35A" },
          referencedProposalMeta: { items: [{ deviceName: "Máy in Canon" }] },
        }),
      );
      const joined = texts.join("\n");
      expect(joined).toContain("Hôm nay, ngày …… tháng …… năm ……, tại …");
      expect(joined).toContain("- Máy in Canon");
      expect(joined).toContain("Kết quả kiểm tra: Drum 35A");
      expect(joined).toMatch(/Hướng khắc phục: …+/);
    });
  });

  it("MANUAL không có mẫu giấy → null", () => {
    expect(buildFormContent({ subType: "MANUAL", meta: {} })).toBeNull();
  });
});

describe("buildPaperModel — chú thích ô điền cho sửa trực tiếp trên giấy (DEV-128)", () => {
  /** Câu in ra của dòng = prefix + giá trị + suffix (khi đã có giá trị): web ghép lại đúng câu của PDF. */
  const printed = (e: any) => {
    const v = e.field === "participant" ? [e.value.salutation, e.value.fullName].filter(Boolean).join(" ") + (e.value.position ? ` - ${e.value.position}` : "") : e.value;
    return `${e.prefix}${v}${e.suffix ?? ""}`;
  };

  const reportMeta = {
    location: "phòng TCKT",
    participants: [
      { salutation: "Bà", fullName: "Nguyễn Thị Nữ Thúy", position: "đại diện phòng TCKT" },
      { salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên KHTH" },
    ],
    inspectedDevices: ["Máy tính", "Máy in"],
    deviceUser: "Nguyễn Thị Nữ Thúy",
    inspectionResult: "Hỏng mainboard",
    remedy: "Liên hệ công ty",
  };

  it("biên bản đã điền: mỗi dòng có ô điền, prefix + giá trị + suffix đúng bằng câu in (text)", () => {
    const model = buildPaperModel({ subType: "CHECK_DAMAGE", createdAt: "2026-01-01T03:00:00Z", department: TCKT, meta: reportMeta })!;
    const lines = model.blocks.filter((b): b is Extract<typeof b, { type: "line" }> => b.type === "line" && !!b.edit);
    expect(lines.map((l) => l.edit!.field)).toEqual([
      "location", "participant", "participant", "device", "device", "deviceUser", "inspectionResult", "remedy",
    ]);
    for (const l of lines) expect(printed(l.edit)).toBe(l.text);
  });

  it("chỉ số người/thiết bị theo thứ tự; câu 'tiến hành kiểm tra…' nằm ở suffix của người CUỐI", () => {
    const model = buildPaperModel({ subType: "CHECK_DAMAGE", department: TCKT, meta: reportMeta })!;
    const people = model.blocks.flatMap((b) => (b.type === "line" && b.edit?.field === "participant" ? [b.edit] : []));
    expect(people.map((p) => p.index)).toEqual([0, 1]);
    expect(people[0].suffix).toBe("");
    expect(people[1].suffix).toContain("tiến hành kiểm tra tình trạng hư hỏng");
    expect(people[1].value).toEqual({ salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên KHTH" });
  });

  it("DEV-141: biên bản của khoa chưa có người đại diện → vẫn có dòng \"- …… - đại diện …\" (gõ được); biên bản KHTH không có", () => {
    const meta = { participants: [{ salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" }] };
    const peopleOf = (m: any) => m.blocks.filter((b: any) => b.type === "line" && b.edit?.field === "participant");
    const khoa = buildPaperModel({ subType: "CHECK_DAMAGE", department: TCKT, meta })!;
    expect(peopleOf(khoa).map((b: any) => b.text)).toEqual([
      "- …………………………… - đại diện phòng TCKT",
      "- Ông Đỗ Mạnh Cường - nhân viên phòng KHTH - VTTBYT tiến hành kiểm tra tình trạng hư hỏng của các thiết bị sau:",
    ]);
    expect(peopleOf(buildPaperModel({ subType: "CHECK_DAMAGE", department: KHTH, meta })!)).toHaveLength(1);
    // Đã có dòng đại diện thì không thêm trùng.
    const withRep = { participants: [{ salutation: "Bà", fullName: "Bùi Thị Hòa", position: "đại diện phòng TCKT" }, ...meta.participants] };
    expect(peopleOf(buildPaperModel({ subType: "CHECK_DAMAGE", department: TCKT, meta: withRep })!)).toHaveLength(2);
  });

  it("biên bản trống: 2 dòng người + 1 dòng thiết bị trống, giá trị rỗng (dòng chấm chỉ nằm ở text)", () => {
    const model = buildPaperModel({ subType: "CONFIRM_STATUS", department: TCKT, meta: {} })!;
    const edits = model.blocks.flatMap((b) => (b.type === "line" && b.edit ? [b.edit] : []));
    expect(edits.filter((e) => e.field === "participant")).toHaveLength(2);
    expect(edits.filter((e) => e.field === "device")).toHaveLength(1);
    expect(edits.find((e) => e.field === "location")).toMatchObject({ value: "" });
    expect(edits.find((e) => e.field === "remedy")).toMatchObject({ value: "" });
    const location = model.blocks.find((b) => b.type === "line" && b.edit?.field === "location") as any;
    expect(location.text).toContain("……"); // PDF vẫn in dòng chấm
  });

  it("thiết bị lấy từ giấy đề xuất được tham chiếu cũng thành ô điền có giá trị", () => {
    const model = buildPaperModel({
      subType: "CONFIRM_STATUS",
      department: TCKT,
      meta: { inspectionResult: "Hết mực" },
      referencedProposalMeta: { items: [{ deviceName: "Máy in Canon" }] },
    })!;
    const device = model.blocks.flatMap((b) => (b.type === "line" && b.edit?.field === "device" ? [b.edit] : []));
    expect(device).toEqual([{ field: "device", index: 0, prefix: "- ", value: "Máy in Canon" }]);
  });

  it("giấy đề xuất: ô đơn vị báo tách đúng trong câu dẫn, bảng thiết bị gõ trực tiếp được", () => {
    const model = buildPaperModel({
      subType: "PROPOSE_REPAIR",
      department: TCKT,
      meta: { reportingUnit: "Phòng TCKT", items: [{ deviceName: "Máy tính", quantity: 1, note: "Hỏng nguồn" }] },
    })!;
    const lead = model.blocks.find((b) => b.type === "line" && b.edit?.field === "reportingUnit") as any;
    expect(lead.edit).toEqual({
      field: "reportingUnit",
      prefix: "",
      suffix: " báo phòng KHTH-VTTBYT xem xét sửa chữa thiết bị sau:",
      value: "Phòng TCKT",
    });
    expect(printed(lead.edit)).toBe(lead.text);
    const table = model.blocks.find((b) => b.type === "table") as any;
    expect(table.editable).toBe(true);
    expect(table.rows).toEqual([["1", "Máy tính", "1", "Hỏng nguồn"]]);
  });

  it("ký tự đánh dấu nội bộ không bao giờ lọt ra câu in", () => {
    const model = buildPaperModel({ subType: "PROPOSE_INK", department: TCKT, meta: {} })!;
    expect(JSON.stringify(model)).not.toContain("\u0001");
  });

  it("PDF không đổi: câu in vẫn đúng như trước khi có chú thích", () => {
    const texts = collectText(
      buildFormContent({ subType: "CHECK_DAMAGE", createdAt: "2026-01-01T03:00:00Z", department: TCKT, meta: reportMeta }),
    );
    expect(texts).toContain("Hôm nay, ngày 01 tháng 01 năm 2026, tại phòng TCKT gồm:");
    expect(texts).toContain("Kết quả kiểm tra: Hỏng mainboard");
  });
});

describe("biên bản của khoa/phòng và của Phòng KHTH-VTTBYT (DEV-135)", () => {
  const PHONG_DD = {
    name: "Phòng Điều Dưỡng",
    code: "PĐD",
    shortName: "Phòng Điều dưỡng",
    representativeSalutation: "Bà",
    representativeName: "Mai Nhã Uyên",
  };
  const lines = (model: any) => model.blocks.filter((b: any) => b.type === "line").map((b: any) => b.text as string);

  it("isDepartmentReport: khoa/phòng thường và khoa chưa rõ là biên bản của khoa; KHTH và CNTT thì không", () => {
    expect(isDepartmentReport(PHONG_DD)).toBe(true);
    expect(isDepartmentReport(null)).toBe(true);
    expect(isDepartmentReport(KHTH)).toBe(false);
    expect(isDepartmentReport(CNTT)).toBe(false);
  });

  it("reportRepresentativeFromDepartment: Bà X - đại diện phòng Y; thiếu tên người đại diện hoặc là KHTH thì null (không bịa)", () => {
    expect(reportRepresentativeFromDepartment(PHONG_DD)).toEqual({ salutation: "Bà", fullName: "Mai Nhã Uyên", position: "đại diện phòng Điều dưỡng" });
    expect(reportRepresentativeFromDepartment({ ...PHONG_DD, representativeName: "  " })).toBeNull();
    expect(reportRepresentativeFromDepartment(TCKT)).toBeNull();
    expect(reportRepresentativeFromDepartment({ ...KHTH, representativeName: "Ai đó" })).toBeNull();
    expect(reportRepresentativeFromDepartment(null)).toBeNull();
  });

  it("biên bản kiểm tra hư hỏng của khoa: đúng mẫu thật (gồm, đại diện, người kiểm tra, người sử dụng, 2 ô ký)", () => {
    const model = buildPaperModel({
      subType: "CHECK_DAMAGE",
      createdAt: "2026-04-20T03:00:00Z",
      department: PHONG_DD,
      meta: {
        location: "phòng Điều dưỡng",
        participants: [
          { salutation: "Bà", fullName: "Mai Nhã Uyên", position: "đại diện phòng Điều dưỡng" },
          { salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" },
        ],
        inspectedDevices: ["Máy tính"],
        deviceUser: "Mai Nhã Uyên",
        inspectionResult: "Hỏng ổ cứng",
        remedy: "Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị",
      },
    })!;
    expect(model.headerLeft.unit).toBe("PHÒNG KHTH - VTTBYT");
    expect(lines(model)).toEqual([
      "Hôm nay, ngày 20 tháng 04 năm 2026, tại phòng Điều dưỡng gồm:",
      "- Bà Mai Nhã Uyên - đại diện phòng Điều dưỡng",
      "- Ông Đỗ Mạnh Cường - nhân viên phòng KHTH - VTTBYT tiến hành kiểm tra tình trạng hư hỏng của các thiết bị sau:",
      "Tên thiết bị:",
      "- Máy tính",
      "Họ và tên người sử dụng: Mai Nhã Uyên",
      "Kết quả kiểm tra: Hỏng ổ cứng",
      "Hướng khắc phục: Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị",
      "Biên bản này được lập thành 2 bản và lưu 1 bản ở phòng Kế hoạch tổng hợp - Vật tư thiết bị y tế.",
    ]);
    expect(model.signers).toEqual(["NGƯỜI SỬ DỤNG", "NGƯỜI KIỂM TRA"]);
    // Mẫu xác nhận tình trạng của khoa cũng đủ 2 ô ký; của KHTH thì chỉ Người kiểm tra.
    expect(buildPaperModel({ subType: "CONFIRM_STATUS", department: PHONG_DD, meta: {} })!.signers).toEqual(["NGƯỜI SỬ DỤNG", "NGƯỜI KIỂM TRA"]);
    expect(buildPaperModel({ subType: "CONFIRM_STATUS", department: KHTH, meta: {} })!.signers).toEqual(["", "NGƯỜI KIỂM TRA"]);
  });

  it("DEV-141: đúng 2 mẫu user gửi 2026-12-07 — khoa (Khoa Nội TM-LH, ảnh 1) và Phòng KHTH-VTTBYT (ảnh 2), cùng thân biên bản", () => {
    const body = ["Tên thiết bị:", "- Máy tính", "Kết quả kiểm tra: Hỏng nguồn điện máy tính thay linh kiện nguồn máy",
      "Hướng khắc phục: Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị",
      "Biên bản này được lập thành 2 bản và lưu 1 bản ở phòng Kế hoạch tổng hợp - Vật tư thiết bị y tế."];
    const cuong = { salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" };
    const common = { subType: "CHECK_DAMAGE", createdAt: "2026-12-05T03:00:00Z" };
    const meta = { inspectedDevices: ["Máy tính"], inspectionResult: "Hỏng nguồn điện máy tính thay linh kiện nguồn máy",
      remedy: "Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị" };

    const khoa = buildPaperModel({ ...common, department: { name: "Khoa Nội TM-LH", code: "KNTMLH", shortName: "Khoa Nội TM-LH" },
      meta: { ...meta, location: "Khoa Nội TM-LH", participants: [{ salutation: "Bà", fullName: "Bùi Thị Hòa", position: "đại diện khoa Nội TM-LH" }, cuong] } })!;
    expect(lines(khoa)).toEqual([
      "Hôm nay, ngày 05 tháng 12 năm 2026, tại Khoa Nội TM-LH gồm:",
      "- Bà Bùi Thị Hòa - đại diện khoa Nội TM-LH",
      "- Ông Đỗ Mạnh Cường - nhân viên phòng KHTH - VTTBYT tiến hành kiểm tra tình trạng hư hỏng của các thiết bị sau:",
      ...body,
    ]);
    expect(khoa.signers).toEqual(["NGƯỜI SỬ DỤNG", "NGƯỜI KIỂM TRA"]);

    const khth = buildPaperModel({ ...common, department: KHTH, meta: { ...meta, location: "phòng KHTH-VTTBYT", participants: [cuong] } })!;
    expect(lines(khth)).toEqual([
      "Hôm nay, ngày 05 tháng 12 năm 2026, tại phòng KHTH-VTTBYT gồm:",
      "- Ông Đỗ Mạnh Cường - nhân viên phòng KHTH - VTTBYT tiến hành kiểm tra tình trạng hư hỏng của các thiết bị sau:",
      ...body,
    ]);
    expect(khth.signers).toEqual(["NGƯỜI SỬ DỤNG", "NGƯỜI KIỂM TRA"]);
  });

  it("biên bản của khoa chưa có người sử dụng: KHÔNG in dòng đó (mẫu Khoa Nội TM-LH, DEV-141); xác nhận tình trạng của khoa cũng dùng mẫu gồm: của khoa", () => {
    const model = buildPaperModel({ subType: "CONFIRM_STATUS", department: PHONG_DD, meta: {} })!;
    expect(lines(model).some((l: string) => l.startsWith("Họ và tên người sử dụng"))).toBe(false);
    const fields = model.blocks.flatMap((b: any) => (b.type === "line" && b.edit ? [b.edit.field] : []));
    expect(fields).not.toContain("deviceUser");
    expect(lines(model)[0]).toMatch(/ gồm:$/);
    expect(model.subtitle).toBe("Kiểm tra tình trạng hư hỏng của trang thiết bị");
    expect(model.subtitleRule).toEqual({ from: 0.42, to: 0.65 });
  });

  it("DEV-141: biên bản xác nhận tình trạng của KHTH giữ mẫu riêng (Xác nhận tình trạng của thiết bị, bao gồm:), gạch dưới tiêu đề đặt quanh tâm chữ", () => {
    const model = buildPaperModel({ subType: "CONFIRM_STATUS", department: KHTH, meta: {} })!;
    expect(model.subtitle).toBe("Xác nhận tình trạng của thiết bị");
    expect(lines(model)[0]).toContain(" bao gồm:");
    expect(model.subtitleRule!.from).toBeGreaterThan(0.3);
    expect(model.subtitleRule!.to).toBeLessThan(0.75);
  });

  it("biên bản của Phòng KHTH-VTTBYT: KHÔNG có dòng người sử dụng", () => {
    for (const subType of ["CHECK_DAMAGE", "CONFIRM_STATUS"]) {
      const model = buildPaperModel({ subType, department: KHTH, meta: { inspectedDevices: ["Máy chủ"] } })!;
      expect(lines(model).some((l: string) => l.startsWith("Họ và tên người sử dụng"))).toBe(false);
      const fields = model.blocks.flatMap((b: any) => (b.type === "line" && b.edit ? [b.edit.field] : []));
      expect(fields).not.toContain("deviceUser");
    }
  });
});

describe("ô chữ ký của biên bản (DEV-146)", () => {
  const img = (name: string) => ({ signatureId: name, signerName: name, width: 90, height: 40, dataUri: `data:image/png;base64,${name}` });
  const PHONG_DD = { name: "Phòng Điều Dưỡng", code: "PĐD", shortName: "Phòng Điều dưỡng" };

  it("biên bản của khoa: [người sử dụng = người lập, người kiểm tra = KHTH], ảnh đặt đúng ô", () => {
    const model = buildPaperModel({
      subType: "CHECK_DAMAGE",
      department: PHONG_DD,
      meta: {},
      signatureImages: { preparer: img("nguoi-lap-khoa"), khth: img("khth") },
    })!;
    expect(model.signers).toEqual(["NGƯỜI SỬ DỤNG", "NGƯỜI KIỂM TRA"]);
    expect(model.signerSlots).toEqual(["preparer", "khth"]);
    expect(model.signatures!.map((s) => s?.signerName)).toEqual(["nguoi-lap-khoa", "khth"]);
  });

  it("chưa gắn chữ ký: ô vẫn có (để chọn) nhưng ảnh là null; không bao giờ lấy ảnh ô trưởng khoa", () => {
    const model = buildPaperModel({ subType: "CONFIRM_STATUS", department: PHONG_DD, meta: {}, signatureImages: { head: img("truong-khoa") } })!;
    expect(model.signerSlots).toEqual(["preparer", "khth"]);
    expect(model.signatures).toEqual([null, null]);
  });

  it("biên bản KHTH loại xác nhận tình trạng: ô đầu để trống (không có ô chọn), chỉ ô người kiểm tra", () => {
    const model = buildPaperModel({ subType: "CONFIRM_STATUS", department: KHTH, meta: {}, signatureImages: { preparer: img("a"), khth: img("khth") } })!;
    expect(model.signers).toEqual(["", "NGƯỜI KIỂM TRA"]);
    expect(model.signerSlots).toEqual([null, "khth"]);
    expect(model.signatures!.map((s) => s?.signerName ?? null)).toEqual([null, "khth"]);
  });

  it("biên bản KHTH loại kiểm tra hư hỏng: đủ 2 ô; ảnh chữ ký nằm trong khối ký của PDF", () => {
    const input = { subType: "CHECK_DAMAGE", department: KHTH, meta: {}, signatureImages: { preparer: img("a"), khth: img("khth") } };
    expect(buildPaperModel(input)!.signerSlots).toEqual(["preparer", "khth"]);
    const content = buildFormContent(input)!;
    const signRow = content[content.length - 1];
    expect(signRow.columns.map((c: any) => !!c.stack?.some((n: any) => n.image))).toEqual([true, true]);
  });
});

describe("printedSignatureSlots / allowedSignatureSlots (DEV-146)", () => {
  it("giấy đề xuất: khoa thường 3 ô, khoa in kiểu KHTH (CNTT) 2 ô", () => {
    expect(printedSignatureSlots("PROPOSE_INK", "PTCKT")).toEqual(["khth", "head", "preparer"]);
    expect(printedSignatureSlots("PROPOSE_INK", "CNTT")).toEqual(["khth", "preparer"]);
  });

  it("biên bản: người sử dụng + người kiểm tra (không có trưởng khoa); KHTH loại xác nhận chỉ còn người kiểm tra", () => {
    expect(printedSignatureSlots("CHECK_DAMAGE", "PTCKT")).toEqual(["preparer", "khth"]);
    expect(printedSignatureSlots("CONFIRM_STATUS", "PTCKT")).toEqual(["preparer", "khth"]);
    expect(printedSignatureSlots("CHECK_DAMAGE", "PKHTH - VTTBYT")).toEqual(["preparer", "khth"]);
    expect(printedSignatureSlots("CONFIRM_STATUS", "PKHTH - VTTBYT")).toEqual(["khth"]);
  });

  it("loại không có mẫu giấy: không có ô nào", () => {
    expect(printedSignatureSlots("MANUAL", "PTCKT")).toEqual([]);
    expect(allowedSignatureSlots("MANUAL")).toEqual([]);
    expect(allowedSignatureSlots("CHECK_DAMAGE")).toEqual(["khth", "preparer"]);
    expect(allowedSignatureSlots("PROPOSE_REPAIR")).toEqual(["khth", "head", "preparer"]);
  });
});
