// Read-only smoke test against the running demo. No orders or holds are created.
import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
const base = process.env.MR_BASE || "http://localhost:5173";
const day = new Date(Date.now() + 28 * 3600000).toISOString().slice(0, 10);
const query = new URLSearchParams({
  from: "Кизляр",
  to: "Астрахань",
  date: day,
  count: "2",
  linked: "42",
});
const search = base + "/app?" + query;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    for (const width of [320, 390, 680, 820, 1024, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        isMobile: width < 500,
        hasTouch: width < 500,
        serviceWorkers: "block",
      });
      page.setDefaultTimeout(5000);
      const card = page.locator(".trip-link").first();
      await page.goto(search);
      await card.waitFor();
      const filters = page.getByRole("button", { name: /^Фильтры/ });
      const before = await filters.boundingBox();
      await filters.click();
      await page.getByLabel("Цена за место до").fill("5000");
      await page.getByRole("button", { name: "Применить" }).click();
      await page.evaluate(() => document.fonts.ready);
      const href = await card.getAttribute("href");
      assert.match(href, /^\/app\/trip\/\d+\?pair=\d+-\d+&count=2&linked=42$/);
      assert.equal(await card.locator("a, button").count(), 0);
      assert(
        (await card.locator(".fare-label small").innerText()).includes("2 ×"),
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const top = (await card.boundingBox()).y;
      assert(
        await card.evaluate((el) => {
          const { left, top, width, height } = el.getBoundingClientRect();
          return [
            [0.5, 0.04],
            [0.03, 0.5],
            [0.5, 0.5],
            [0.97, 0.5],
            [0.5, 0.95],
          ].every(
            ([x, y]) =>
              document
                .elementFromPoint(left + width * x, top + height * y)
                ?.closest("a") === el,
          );
        }),
      );
      const target = {
        320: ".pickup",
        390: ".endpoint strong",
        680: ".trip-rating",
        820: ".fare-label",
        1024: ".btn",
      }[width];
      if (target) {
        const el = card.locator(target).first();
        if (width < 500) await el.tap();
        else await el.click();
      } else await card.press("Enter");
      await page.waitForURL(base + href);
      await page
        .getByRole("button", { name: "Выбрать места", exact: true })
        .waitFor();
      assert.equal(await page.locator(".chair").count(), 0);
      assert(
        await page
          .locator(".point")
          .evaluate(
            (el) =>
              el.matches("a") &&
              el.href.startsWith("https://yandex.ru/maps/") &&
              el.target === "_blank",
          ),
      );
      await page.getByText("Назад", { exact: true }).first().click();
      await page.waitForURL(search);
      await card.waitFor();
      await page.locator(".trip-link:focus").waitFor();
      assert(Math.abs((await card.boundingBox()).y - top) < 2);
      await filters.click();
      assert.equal(
        await page.getByLabel("Цена за место до").inputValue(),
        "5000",
      );
      await page.getByRole("button", { name: "Закрыть" }).click();
      assert(Math.abs((await filters.boundingBox()).x - before.x) < 2);
      await page.close();
      console.log(engine.name(), width, "OK");
    }
  } finally {
    await browser.close();
  }
}
