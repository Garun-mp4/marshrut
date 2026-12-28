// Read-only browser probes. Network overrides are explicitly synthetic.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.env.MR_BASE;
assert(/^http:\/\/localhost:\d+$/.test(base) && !base.endsWith(":5173"));
const browser = await chromium.launch();
const day = new Date(Date.now() + 4 * 3600000 + 3 * 86400000)
  .toISOString()
  .slice(0, 10);
try {
  for (const slow of [false, true]) {
    const p = await browser.newPage({
      viewport: { width: 390, height: 720 },
      hasTouch: true,
      serviceWorkers: "block",
      timezoneId: "America/Los_Angeles",
    });
    p.setDefaultTimeout(15000);
    const c = await p.context().newCDPSession(p);
    const calls = [];
    p.on("request", (r) =>
      calls.push(r.url().slice(base.length).split("?")[0]),
    );
    if (slow) {
      await c.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await c.send("Network.enable");
      await c.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 120,
        downloadThroughput: 300000,
        uploadThroughput: 90000,
      });
    }
    await p.goto(base + "/app?date=" + day, { waitUntil: "domcontentloaded" });
    const card = p.locator(".trip-link").first();
    await card.waitFor();
    console.log(
      "search",
      slow ? "slow" : "normal",
      Math.round(await p.evaluate(() => performance.now())),
      "ms",
      calls.length,
      "requests",
      calls.filter((x) => x.startsWith("/api/")).length,
      "API",
    );
    assert(!calls.some((x) => x.includes("Landing") || x.includes("/media/")));
    assert((await card.innerText()).includes("09:30"));
    if (!slow) {
      await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const box = await card.boundingBox();
      const before = p.url();
      const swipe = (type, y) =>
        c.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: type === "touchEnd" ? [] : [{ x: 160, y }],
        });
      await swipe("touchStart", box.y + 92);
      for (let i = 1; i <= 8; i++)
        await swipe("touchMove", box.y + 92 - i * 10);
      await swipe("touchEnd", 0);
      await p.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
      );
      assert.equal(p.url(), before);
      await c.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
      assert.equal(await p.evaluate(() => visualViewport.scale), 2);
      await c.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
      await p.setViewportSize({ width: 320, height: 480 });
      await p.addStyleTag({ content: "html{font-size: 24px}" });
      await card
        .locator("h3")
        .evaluate(
          (e) =>
            (e.textContent =
              "Междугородная пассажирская транспортная компания Северный берег"),
        );
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      await p.screenshot({ path: "../.local/check/large-text.png" });
      await card.press("Enter");
      await p
        .getByRole("button", { name: "Выбрать место", exact: true })
        .click();
      await p.getByRole("button", { name: /Место 7,/ }).click();
      await p.route("**/api/v1/trips/*/availability?*", async (route) => {
        const response = await route.fetch();
        const json = await response.json();
        json.items[0].taken["7"] = "taken";
        await route.fulfill({ response, json });
      });
      await p
        .getByRole("alert")
        .filter({ hasText: /уже недоступны.*7/ })
        .waitFor();
      assert(await p.getByText("Продолжить", { exact: true }).isDisabled());
      await p.getByRole("button", { name: /Место 7,/ }).click();
      await p.getByRole("button", { name: /Место 8,/ }).click();
      assert(await p.getByText("Продолжить", { exact: true }).isEnabled());
      console.log("swipe, scale, text, stale availability and recovery OK");
    }
    await p.close();
  }
} finally {
  await browser.close();
}
