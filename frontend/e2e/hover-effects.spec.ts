import { test, expect, type Locator, type Page } from "@playwright/test";

/**
 * FE-59 — hiệu ứng hover (đã chỉnh NHẸ hơn ở lần 2). Kiểm STYLE TÍNH TOÁN sau khi chuyển động kết thúc (poll, không sleep cố định)
 * để chắc class/utility thật sự được áp: nút đổi bóng (không nhấc), thẻ KPI nhấc 1px + bóng, dòng bảng có vạch teal, icon sidebar
 * phóng nhẹ, `link-hover` hiện gạch chân, ô nhập đổi viền khi rê chuột/focus NHƯNG ô lỗi (`aria-invalid`) luôn giữ viền đỏ, và TẮT
 * dịch chuyển khi hệ điều hành bật "giảm chuyển động". Không kiểm ảnh (ảnh hover không ổn định).
 */
const style = (el: Locator, prop: string) =>
  el.evaluate((node, p) => node.ownerDocument.defaultView!.getComputedStyle(node).getPropertyValue(p), prop);

const INPUT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Chèn khối thử vào trang thật (CSS của app áp dụng nguyên vẹn). Chuỗi script → không cần kiểu DOM trong tsconfig e2e. */
async function addProbe(page: Page, html: string) {
  await page.evaluate(
    `(() => { const box = document.createElement("div"); box.id = "probe";
      box.style.cssText = "position:fixed;left:40px;top:40px;z-index:99999;background:white;padding:12px;display:flex;flex-direction:column;gap:12px;width:280px";
      box.innerHTML = ${JSON.stringify(html)}; document.body.appendChild(box); })()`,
  );
}

test.describe("FE-59 — Hiệu ứng hover", () => {
  test("nút chính đổi bóng mượt khi rê chuột, KHÔNG nhấc lên", async ({ page }) => {
    await page.goto("/app/users");
    const button = page.locator("main button.bg-primary").first();
    await expect(button).toBeVisible();
    const before = await style(button, "box-shadow");

    await button.hover();
    await expect.poll(() => style(button, "box-shadow")).not.toBe(before);
    expect(await style(button, "translate")).toBe("none");

    await page.mouse.move(0, 0);
    await expect.poll(() => style(button, "box-shadow")).toBe(before);
  });

  test("thẻ KPI Tổng quan nhấc 1px + đổ bóng khi rê chuột", async ({ page }) => {
    await page.goto("/app");
    const card = page.locator('a[title^="Xem danh sách"]').first();
    await expect(card).toBeVisible();
    const before = await style(card, "box-shadow");

    await card.hover();
    await expect.poll(() => style(card, "translate")).toBe("0px -1px");
    expect(await style(card, "box-shadow")).not.toBe(before);
  });

  test("dòng bảng đổi nền và hiện vạch teal bên trái khi rê chuột", async ({ page }) => {
    await page.goto("/app/users");
    const row = page.locator("tbody tr").first();
    await expect(row).toBeVisible();
    const bgBefore = await style(row, "background-color");
    expect(await style(row, "box-shadow")).toBe("none");

    // Rê vào ô giữa dòng (không phải nút thao tác) để chắc chắn là hover cấp dòng.
    await row.locator("td").nth(1).hover();
    await expect.poll(() => style(row, "background-color")).not.toBe(bgBefore);
    await expect.poll(() => style(row, "box-shadow")).toContain("inset");
  });

  test("icon thanh bên phóng nhẹ khi rê chuột vào mục điều hướng", async ({ page }) => {
    await page.goto("/app/users");
    const links = page.getByRole("navigation", { name: "Điều hướng chính" }).getByRole("link");
    // Mục thứ 2 trở đi không phải trang đang mở (đang ở /app/users) nên không bị trạng thái active che.
    const target = links.nth(1);
    const icon = target.locator("svg").first();
    expect(await style(icon, "scale")).toBe("none");

    await target.hover();
    await expect.poll(() => style(icon, "scale")).toBe("1.1");
  });

  test("tiện ích link-hover: gạch chân trong suốt khi nghỉ, hiện màu chữ khi rê chuột", async ({ page }) => {
    await page.goto("/app/users");
    await addProbe(page, `<a id="probe-link" href="#" class="link-hover text-primary">Liên kết thử</a>`);
    const link = page.locator("#probe-link");
    expect(await style(link, "text-decoration-line")).toContain("underline");
    expect(await style(link, "text-decoration-color")).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);

    await link.hover();
    await expect.poll(() => style(link, "text-decoration-color")).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
  });

  test("ô nhập: rê chuột đổi viền nhẹ, focus viền đậm hơn, rời đi trả lại viền gốc", async ({ page }) => {
    await page.goto("/app/users");
    await addProbe(page, `<input id="probe-ok" aria-label="thử" class="${INPUT_CLASS}" />`);
    const input = page.locator("#probe-ok");
    const rest = await style(input, "border-top-color");

    await input.hover();
    await expect.poll(() => style(input, "border-top-color")).not.toBe(rest);
    const hovered = await style(input, "border-top-color");

    await input.focus();
    await page.mouse.move(0, 0); // bỏ hover, chỉ còn focus
    await expect.poll(() => style(input, "border-top-color")).not.toBe(rest);
    expect(await style(input, "border-top-color")).not.toBe(hovered); // focus đậm hơn hover

    await input.blur();
    await expect.poll(() => style(input, "border-top-color")).toBe(rest);
  });

  test("ô LỖI (aria-invalid) giữ viền đỏ khi rê chuột và khi focus — hover/focus teal không che viền lỗi", async ({ page }) => {
    await page.goto("/app/users");
    await addProbe(
      page,
      `<input id="probe-ok" aria-label="ok" class="${INPUT_CLASS}" />
       <input id="probe-bad" aria-label="loi" aria-invalid="true" class="${INPUT_CLASS}" />
       <textarea id="probe-bad-ta" aria-label="loi2" aria-invalid="true" class="${INPUT_CLASS}"></textarea>
       <select id="probe-bad-sel" aria-label="loi3" aria-invalid="true" class="${INPUT_CLASS}"><option>a</option></select>`,
    );
    const ok = await style(page.locator("#probe-ok"), "border-top-color");

    for (const id of ["#probe-bad", "#probe-bad-ta", "#probe-bad-sel"]) {
      const el = page.locator(id);
      const rest = await style(el, "border-top-color");
      expect(rest, `${id}: viền lỗi phải khác viền thường`).not.toBe(ok);

      await el.hover();
      await page.waitForTimeout(350); // vượt thời lượng chuyển động để chắc chắn không phải "chưa kịp đổi"
      expect(await style(el, "border-top-color"), `${id}: hover không được đè viền lỗi`).toBe(rest);

      await el.focus();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(350);
      expect(await style(el, "border-top-color"), `${id}: focus không được đè viền lỗi`).toBe(rest);
      await el.blur();
    }
  });

  test("ô chỉ đọc / bị khoá và checkbox KHÔNG đổi viền khi rê chuột", async ({ page }) => {
    await page.goto("/app/users");
    await addProbe(
      page,
      `<input id="probe-ro" aria-label="ro" readonly class="${INPUT_CLASS}" />
       <input id="probe-dis" aria-label="dis" disabled class="${INPUT_CLASS}" />
       <input id="probe-cb" aria-label="cb" type="checkbox" class="size-4 rounded border-input" />`,
    );
    for (const id of ["#probe-ro", "#probe-cb"]) {
      const el = page.locator(id);
      const rest = await style(el, "border-top-color");
      await el.hover();
      await page.waitForTimeout(350);
      expect(await style(el, "border-top-color"), `${id} không được đổi viền khi hover`).toBe(rest);
    }
  });

  test("bật 'giảm chuyển động' thì thẻ và icon KHÔNG dịch chuyển/phóng khi rê chuột", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/app");
    const card = page.locator('a[title^="Xem danh sách"]').first();
    await expect(card).toBeVisible();
    await card.hover();
    await page.waitForTimeout(300);
    expect(await style(card, "translate")).toBe("none");

    const target = page.getByRole("navigation", { name: "Điều hướng chính" }).getByRole("link").nth(1);
    await target.hover();
    await page.waitForTimeout(300);
    expect(await style(target.locator("svg").first(), "scale")).toBe("none");
  });
});
