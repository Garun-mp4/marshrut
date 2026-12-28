import { chromium, webkit, firefox } from "playwright";
import assert from "node:assert/strict";
const base = process.env.MR_BASE || "http://localhost:5217";
const failures = [];
const check = (v, msg) => {
  if (!v) failures.push(msg);
};
for (const engine of [chromium, webkit, firefox]) {
  const b = await engine.launch();
  try {
    const context = await b.newContext({
      viewport: { width: 360, height: 640 },
      hasTouch: true,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    const name = engine.name();
    const shot = async (label) => {
      if (engine === chromium)
        await page.screenshot({ path: "../.local/check/" + label + ".png" });
    };
    for (const path of ["/", "/app"]) {
      const label = name + path;
      await page.goto(base + path);
      const button = page.getByRole("button", { name: "Меню", exact: true });
      const menu = page.locator("nav.open");
      await button.tap();
      await menu.waitFor();
      await shot(path === "/" ? "landing-menu" : "app-menu");
      check(
        (await button.getAttribute("aria-expanded")) === "true",
        label + " expanded",
      );
      check(
        await page.evaluate(
          () =>
            document.body.style.overflow === "hidden" &&
            !!document.querySelector("[inert]"),
        ),
        label + " locked",
      );
      await page.keyboard.press("Shift+Tab");
      check(
        await button.evaluate((e) => document.activeElement === e),
        label + " reverse tab",
      );
      await page.keyboard.press("Tab");
      check(
        await menu
          .locator("a")
          .first()
          .evaluate((e) => document.activeElement === e),
        label + " tab",
      );
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });
      check(!(await menu.count()), label + " Escape");
      check(
        await button.evaluate((e) => document.activeElement === e),
        label + " focus",
      );

      await button.press("Enter");
      await menu.waitFor();
      await page.mouse.click(100, 612);
      await menu.waitFor({ state: "detached" });
      check(!(await menu.count()), label + " outside");

      await button.tap();
      await menu.waitFor();
      await page.setViewportSize({ width: 1024, height: 430 });
      await menu.waitFor({ state: "detached" });
      await page.setViewportSize({ width: 360, height: 640 });
      await page.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
      );
      await menu.waitFor({ state: "detached" });
      check(!(await menu.count()), label + " resize");

      await button.tap();
      await menu.waitFor();
      await page.goBack();
      await menu.waitFor({ state: "detached" });
      await button.tap();
      await menu.locator("a").first().click();
      await page.waitForURL(base + "/app");
      await menu.waitFor({ state: "detached" });
      check(!(await menu.count()), label + " link");
    }
    await page.getByText("Завтра", { exact: true }).click();
    const first = page.locator(".trip-link").first();
    await first.waitFor();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [
      320, 354, 356, 359, 361, 389, 419, 421, 430, 599, 601, 649, 651, 679, 681,
      699, 701, 768, 819, 821, 999, 1001, 1024, 1049, 1051, 1280, 1440, 1920,
    ]) {
      await page.setViewportSize({ width, height: width === 768 ? 360 : 800 });
      check(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        name + " width " + width,
      );
    }
    await page.setViewportSize({ width: 390, height: 720 });
    for (const y of [0, 20, 110, 109, 410, 70]) {
      await page.evaluate((y) => scrollTo(0, y), y);
      await shot("scroll-" + y);
    }
    const link = await first.getAttribute("href");
    const tab = await page.context().newPage();
    await tab.goto(base + link);
    await tab.waitForURL(base + link);
    await tab
      .getByRole("button", { name: "Выбрать место", exact: true })
      .waitFor();
    await tab.close();
    await first.press("Enter");
    await page
      .getByRole("button", { name: "Выбрать место", exact: true })
      .waitFor();
    await page.goBack();
    await page.locator(".trip-link:focus").waitFor();
    // Remove the result in the network response just before returning.
    await first.press("Enter");
    await page
      .getByRole("button", { name: "Выбрать место", exact: true })
      .waitFor();
    await page.route(/\/api\/v1\/trips\?/, async (r) =>
      r.fulfill({ json: { items: [], nearest: [] } }),
    );
    await page.goBack();
    await page.locator(".empty-search:focus").waitFor();
    console.log(name, "search + new tab + return + removed");
  } finally {
    await b.close();
  }
}
console.log(failures);
assert.deepEqual(failures, []);
