// DEV-141 — dựng PDF THẬT (pdfmake không mock) từ bố cục biên bản: gạch ngắn dưới tiêu đề phụ + dòng đại diện khoa không làm vỡ PDF.
import path from "path";
import pdfMake from "pdfmake";
import { buildFormContent, SUBTITLE_WIDTH_PT } from "../documentForm.template";

const TINOS_DIR = path.join(__dirname, "..", "..", "..", "assets", "fonts", "Tinos");

describe("buildFormContent → PDF thật (DEV-141)", () => {
  beforeAll(() => {
    pdfMake.addFonts({
      Tinos: {
        normal: path.join(TINOS_DIR, "Tinos-Regular.ttf"),
        bold: path.join(TINOS_DIR, "Tinos-Bold.ttf"),
        italics: path.join(TINOS_DIR, "Tinos-Italic.ttf"),
        bolditalics: path.join(TINOS_DIR, "Tinos-BoldItalic.ttf"),
      },
    });
    pdfMake.setLocalAccessPolicy((p: string) => p.startsWith(TINOS_DIR));
  });

  const render = async (content: any[]): Promise<Buffer> =>
    pdfMake.createPdf({ pageSize: "A4", defaultStyle: { font: "Tinos", fontSize: 14 }, content } as any).getBuffer();

  it("biên bản của khoa: tiêu đề phụ có gạch ngắn (canvas) và PDF dựng được, 1 trang", async () => {
    const content = buildFormContent({
      subType: "CHECK_DAMAGE",
      createdAt: "2026-12-05T03:00:00Z",
      department: { name: "Khoa Nội TM-LH", code: "K1", shortName: "Khoa Nội TM-LH" },
      meta: { inspectedDevices: ["Máy tính"], participants: [{ salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" }] },
    })!;
    expect(JSON.stringify(content)).toContain('"canvas"');
    const buf = await render(content);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
    expect((buf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length).toBe(1);
  });

  it("số đo bề ngang tiêu đề phụ (gạch chân) khớp font Tinos Bold thật, sai số < 0,5pt", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fontkit = require("fontkit");
    const font = fontkit.openSync(path.join(TINOS_DIR, "Tinos-Bold.ttf"));
    for (const [text, width] of Object.entries(SUBTITLE_WIDTH_PT)) {
      const real = (font.layout(text).advanceWidth / font.unitsPerEm) * 14;
      expect(Math.abs(real - width)).toBeLessThan(0.5);
    }
  });

  it("giấy đề xuất không có gạch dưới tiêu đề phụ (chỉ biên bản)", () => {
    const content = buildFormContent({ subType: "PROPOSE_INK", department: { name: "Khoa A", code: "A" }, meta: {} })!;
    expect(JSON.stringify(content)).not.toContain('"canvas"');
  });
});
