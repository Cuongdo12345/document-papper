import { describe, expect, it } from "vitest";
import { detectSignatureLayout, toGray, type GrayImage } from "../scanLayout";
import { inkBounds, inkToAlpha } from "../inkToAlpha";

const W = 900;
const H = 1270;

/** Trang trắng; `rect` vẽ khối mực (độ sáng 20), `line` vẽ đường ngang dày 2px (cho phép nghiêng `slope` px trên toàn bề ngang). */
function makePage() {
  const data = new Uint8ClampedArray(W * H).fill(245);
  const rect = (x: number, y: number, w: number, h: number) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data[j * W + i] = 20;
  };
  const line = (y: number, slope = 0) => {
    for (let x = 120; x < 780; x++) {
      const yy = y + Math.round((slope * (x - 120)) / 660);
      for (let k = 0; k < 2; k++) data[(yy + k) * W + x] = 20;
    }
  };
  const img = (): GrayImage => ({ width: W, height: H, data });
  return { data, rect, line, img };
}

/** Khối ký 3 ô dưới bảng kết thúc ở `tableY`: nhãn ở tableY+60, nét ký ngay dưới. */
function drawSignatureBlock(p: ReturnType<typeof makePage>, tableY: number, columns = 3) {
  const labelY = tableY + 60;
  const xs = columns === 3 ? [150, 400, 650] : [200, 600];
  xs.forEach((x) => {
    p.rect(x, labelY, 130, 16); // nhãn in đậm
    p.rect(x + 10, labelY + 40, 100, 6); // nét ký
    p.rect(x + 5, labelY + 90, 120, 14); // tên in
  });
  return { labelY, xs };
}

describe("detectSignatureLayout", () => {
  it("tìm 3 ô ký dưới bảng, đúng vai trò và đúng vị trí", () => {
    const p = makePage();
    p.line(520);
    const { labelY, xs } = drawSignatureBlock(p, 520);
    const layout = detectSignatureLayout(p.img());

    expect(layout.confidence).toBe("high");
    expect(layout.columns.map((c) => c.role)).toEqual(["KHTH", "HEAD", "PREPARER"]);
    layout.columns.forEach((c, i) => {
      const left = c.box.x * W;
      const right = (c.box.x + c.box.w) * W;
      // Ô ký phủ nét ký + tên in của đúng cột, và nằm DƯỚI dòng nhãn.
      expect(left).toBeLessThanOrEqual(xs[i] + 10);
      expect(right).toBeGreaterThanOrEqual(xs[i] + 110);
      expect(c.box.y * H).toBeGreaterThan(labelY + 16);
      expect((c.box.y + c.box.h) * H).toBeGreaterThanOrEqual(labelY + 100);
    });
  });

  it("bảng dài hơn thì khối ký tụt xuống theo, không dùng toạ độ cố định", () => {
    const short = makePage();
    short.line(430);
    drawSignatureBlock(short, 430);
    const long = makePage();
    long.line(560);
    drawSignatureBlock(long, 560);

    const a = detectSignatureLayout(short.img());
    const b = detectSignatureLayout(long.img());
    expect(b.columns[1].box.y * H - a.columns[1].box.y * H).toBeGreaterThan(100);
  });

  it("giấy chỉ có 2 ô ký (KHTH, Người lập)", () => {
    const p = makePage();
    p.line(500);
    drawSignatureBlock(p, 500, 2);
    const layout = detectSignatureLayout(p.img());
    expect(layout.columns.map((c) => c.role)).toEqual(["KHTH", "PREPARER"]);
  });

  it("chịu được scan nghiêng vài điểm ảnh và bóng đen sát mép giấy", () => {
    const p = makePage();
    p.line(520, 6);
    p.rect(0, 0, 25, H); // vệt đen mép trái như trang 3 của bản scan thật
    p.rect(880, 200, 8, 900); // nhiễu mép phải
    drawSignatureBlock(p, 526);
    const layout = detectSignatureLayout(p.img());
    expect(layout.confidence).toBe("high");
    expect(layout.columns).toHaveLength(3);
  });

  it("đốm bụi rải rác bên dưới khối ký không kéo dài vùng cắt", () => {
    const p = makePage();
    p.line(520);
    const { labelY } = drawSignatureBlock(p, 520);
    p.rect(300, 1100, 2, 2);
    p.rect(500, 1180, 3, 3);
    const layout = detectSignatureLayout(p.img());
    layout.columns.forEach((c) => expect((c.box.y + c.box.h) * H).toBeLessThan(labelY + 160));
  });

  it("không tìm thấy khối ký thì trả vùng đoán với độ tin cậy thấp (để người dùng kéo chỉnh)", () => {
    const p = makePage();
    const layout = detectSignatureLayout(p.img());
    expect(layout.confidence).toBe("low");
    expect(layout.columns).toHaveLength(3);
  });

  it("toGray đổi RGBA sang độ sáng", () => {
    const g = toGray(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1);
    expect(Array.from(g.data)).toEqual([255, 0]);
  });
});

describe("inkToAlpha", () => {
  it("nền giấy thành trong suốt, mực đặc giữ nguyên màu và đục hoàn toàn", () => {
    // [giấy trắng][xanh đậm][xám bóng scan nhẹ]
    const px = new Uint8ClampedArray([255, 255, 255, 255, 20, 40, 160, 255, 230, 230, 230, 255]);
    inkToAlpha(px);
    expect(px[3]).toBe(0);
    expect(px[7]).toBe(255);
    expect([px[4], px[5], px[6]]).toEqual([20, 40, 160]);
    expect(px[11]).toBe(0); // bóng nhẹ biến mất
  });

  it("nét mảnh (điểm ảnh nửa tối) có alpha trung gian và giữ sắc xanh", () => {
    const px = new Uint8ClampedArray([140, 150, 220, 255]);
    inkToAlpha(px);
    expect(px[3]).toBeGreaterThan(40);
    expect(px[3]).toBeLessThan(255);
    expect(px[2]).toBeGreaterThan(px[0]); // vẫn xanh
  });

  it("inkBounds trả hộp bao của vùng có mực, ảnh trống trả null", () => {
    const px = new Uint8ClampedArray(4 * 4 * 4);
    expect(inkBounds(px, 4, 4)).toBeNull();
    px[(2 * 4 + 1) * 4 + 3] = 255;
    px[(3 * 4 + 2) * 4 + 3] = 255;
    expect(inkBounds(px, 4, 4)).toEqual({ x: 1, y: 2, w: 2, h: 2 });
  });
});

describe('detectSignatureLayout — bản scan thật (DEV-145/FE-72)', () => {
  it('scan nghiêng ~1° (đường kẻ lệch 14 px) vẫn tìm đúng bảng và 3 ô ký', () => {
    const p = makePage();
    p.line(520, 14);
    drawSignatureBlock(p, 520);
    const layout = detectSignatureLayout(p.img());
    expect(layout.confidence).toBe('high');
    expect(layout.columns.map((c) => c.role)).toEqual(['KHTH', 'HEAD', 'PREPARER']);
  });

  it('nét ký/nháy sát nhãn "Trưởng khoa" không làm nhãn tách thành 2 cụm (vẫn đúng 3 ô)', () => {
    const p = makePage();
    p.line(520);
    const { labelY } = drawSignatureBlock(p, 520);
    p.rect(365, labelY, 14, 16); // nét nháy trước nhãn Trưởng khoa, cách nhãn ~21px
    const layout = detectSignatureLayout(p.img());
    expect(layout.columns.map((c) => c.role)).toEqual(['KHTH', 'HEAD', 'PREPARER']);
  });

  it('scan nhạt (mực xám ~180) vẫn tìm được bảng nhờ thử lại với ngưỡng mực cao hơn', () => {
    const p = makePage();
    p.line(520);
    drawSignatureBlock(p, 520);
    for (let i = 0; i < p.data.length; i++) if (p.data[i] === 20) p.data[i] = 178;
    const layout = detectSignatureLayout(p.img());
    expect(layout.confidence).toBe('high');
    expect(layout.columns).toHaveLength(3);
  });
});
