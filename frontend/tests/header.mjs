import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";

const base = process.env.MR_BASE || "http://localhost:5173";
const orders = Array.from({ length: 20 }, (_, id) => ({
  id: id + 1,
  a: 0,
  b: 1,
  status: "confirmed",
  needsReply: false,
  people: [{ active: true, seat: 7, ticket: true }],
  trip: {
    phase: "ready",
    delay: 0,
    stops: ["Астрахань", "Кизляр"].map((city, i) => ({
      city,
      zone: "Europe/Astrakhan",
      at: new Date(Date.now() + (24 + id + 4 * i) * 3600000).toISOString(),
    })),
  },
}));

for (const engine of [chromium, webkit, firefox]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      serviceWorkers: "block",
      hasTouch: true,
    });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/v1/**", (r) => {
      const path = new URL(r.request().url()).pathname;
      const json = path.endsWith("/me")
        ? { id: 1, name: "Руслан", roles: [] }
        : path.endsWith("/orders")
          ? orders
          : {};
      return r.fulfill({ json });
    });
    const scroll = async (y, shown) => {
      await page.evaluate((y) => scrollTo(0, y), y);
      await page.waitForFunction(
        ({ y, shown }) => {
          const bar = document.querySelector(".appbar").getBoundingClientRect();
          const tabs = document
            .querySelector(".order-sections")
            ?.getBoundingClientRect();
          return (
            scrollY === y &&
            (shown ? bar.top === 0 : bar.bottom <= 0) &&
            (!tabs || tabs.top === (shown ? bar.height + 8 : 8))
          );
        },
        { y, shown },
      );
    };
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      for (const path of ["/", "/app/orders"]) {
        const reducedMotion = path === "/" ? "no-preference" : "reduce";
        await page.emulateMedia({ reducedMotion });
        await page.goto(base + path);
        await page
          .locator(path === "/" ? ".hero" : ".journey")
          .first()
          .waitFor();
        await page.evaluate(() => document.fonts.ready);
        const height = await page.evaluate(
          () => document.documentElement.scrollHeight,
        );
        await scroll(410, false);
        await scroll(409, true);
        await scroll(413, true);
        await scroll(430, false);
        await scroll(429, true);
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollHeight),
          height,
        );
        if (width === 390) {
          const menu = page.getByRole("button", { name: "Меню" });
          // Locator.tap scrolls sticky elements into view before the tap.
          const box = await menu.boundingBox();
          await page.touchscreen.tap(
            box.x + box.width / 2,
            box.y + box.height / 2,
          );
          await page.locator("nav.open").waitFor();
          await page.mouse.click(100, 600);
          await page.locator("nav.open").waitFor({ state: "detached" });
          assert.equal(await page.evaluate(() => scrollY), 429);
        }
        await page.evaluate(() => scrollTo(0, 0));
        await page.waitForFunction(
          () =>
            document.querySelector(".appbar").getBoundingClientRect().top === 0,
        );
      }
    }
    assert.deepEqual(errors, []);
    console.log(engine.name(), "header scroll, menu, sticky tabs OK");
  } finally {
    await browser.close();
  }
}
