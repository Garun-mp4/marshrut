// Read-only exercise on a seeded demo. Driver ratings are simulated in the browser.
import { chromium, webkit, firefox } from "playwright";
import assert from "node:assert/strict";
const base = process.env.MR_BASE || "http://localhost:5173";
const day = new Date(Date.now() + 28 * 3600000).toISOString().slice(0, 10);
for (const engine of [chromium, webkit, firefox]) {
  const b = await engine.launch();
  try {
    const p = await b.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      serviceWorkers: "block",
    });
    p.setDefaultTimeout(7500);
    const data = await (
      await p.request.get(base + "/api/v1/trips?date=" + day)
    ).json();
    const trip = data.items.find(
      (t) => t.price === 145000 && !t.taken[7] && !t.taken[8],
    );
    assert(trip, "Run on fresh demo before booking");
    const url = base + "/app/trip/" + trip.id + "?pair=0-1&count=2";
    const button = (name) => p.getByRole("button", { name, exact: true });
    const dock = p.locator(".booking-dock");
    const dialog = p.getByRole("dialog");
    const price = async (value) =>
      assert.equal(
        (await dock.locator("strong").innerText()).replace(/\D/g, ""),
        String(value),
      );
    const visible = async () => {
      const r = await dock.boundingBox();
      assert(
        r.y >= 0 && r.y + r.height <= p.viewportSize().height + 1,
        JSON.stringify(r),
      );
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
    };
    await p.goto(url);
    await p.getByText("Нет оценок", { exact: true }).waitFor();
    await price(2900);
    assert.equal(await p.locator(".cabin, .dock-bags, .checkout").count(), 0);
    const map = p.locator("a.point");
    assert.equal(
      new URL(await map.getAttribute("href")).searchParams.get("text"),
      trip.stops[trip.a].coords,
    );
    assert.equal(await map.getAttribute("target"), "_blank");
    await button("Выбрать места").tap();
    await button("Багаж").waitFor();
    await price(1450);
    await button("Багаж").tap();
    await dialog.getByText(/Выберите место на схеме/).waitFor();
    await button("К выбору мест").click();
    await button("Назад").click();
    await button("Выбрать места").waitFor();
    await p.route("**/api/v1/driver-card?*", async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.reviews = [5, 5, 4, 5, 5].map((score) => ({
        score,
        text: "",
        ratings: [],
      }));
      await route.fulfill({ response, json });
    });
    await p.reload();
    const driver = p.locator(".detail-link").first();
    await driver.getByText("4,8", { exact: true }).waitFor();
    await driver.press("Enter");
    await dialog.getByText("4,8", { exact: true }).waitFor();
    await p.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert(await driver.evaluate((el) => el === document.activeElement));
    await p.locator(".detail-link").nth(1).tap();
    await dialog.getByText(trip.bus.name, { exact: true }).waitFor();
    await p.touchscreen.tap(6, 6);
    await dialog.waitFor({ state: "detached" });
    await p.locator(".carrier-link").click();
    await dialog.getByText("Оценки · Нет оценок").waitFor();
    await button("Закрыть").click();
    await button("Выбрать места").click();
    await p.locator(".cabin").waitFor();
    assert.equal(await p.locator(".trip-info, .checkout").count(), 0);
    const seat = (n) =>
      p.getByRole("button", { name: new RegExp("^Место " + n + ",") });
    const cabin = p.locator(".cabin");
    const trunk = button("Багажник");
    await cabin.locator(".bus-cap").evaluateAll(async (images) => {
      await Promise.all(images.map((img) => img.decode()));
    });
    assert.equal(await cabin.locator(".seatrow").count(), trip.bus.rows.length);
    assert.equal(await cabin.locator(".chair").count(), trip.bus.count);
    assert(await seat(16).isDisabled());
    await seat(7).click();
    assert(await button("Продолжить").isDisabled());
    await seat(8).click();
    await price(2900);
    await trunk.tap();
    const plus = button("Добавить чемодан · место 7");
    for (let i = 0; i < 4; i++) await plus.click();
    assert(await plus.isDisabled());
    for (let i = 0; i < 3; i++)
      await button("Убрать чемодан · место 7").click();
    await button("Добавить большой чемодан · место 8").click();
    await dialog.getByLabel("Ручная кладь").last().check();
    await dialog
      .locator("footer")
      .getByText(/3\s350/)
      .waitFor();
    await button("Готово").click();
    assert(await trunk.evaluate((el) => el === document.activeElement));
    await price(3350);
    await button("Продолжить").click();
    await p.getByRole("heading", { name: "Оформление" }).waitFor();
    await p.getByLabel("Электронная почта", { exact: true }).waitFor();
    assert.equal(await p.locator(".checkout select").count(), 0);
    assert.equal(await p.locator(".booking-login input").count(), 2);
    assert.equal(
      (await p.locator(".checkout-price strong").innerText()).replace(
        /\D/g,
        "",
      ),
      "3350",
    );
    const seats = p.locator(".checkout-seats");
    await seats.getByText(/7, 8/).waitFor();
    await seats.getByText(/Багаж × 2/).waitFor();
    assert.equal(
      new URL(
        await p.locator(".checkout-stop").getAttribute("href"),
      ).searchParams.get("text"),
      trip.stops[trip.a].coords,
    );
    assert.equal(
      await p.locator(".cabin, .trip-info, .booking-dock").count(),
      0,
    );
    await p.goBack();
    await p.locator(".cabin").waitFor();
    await price(3350);
    await button("Назад").click();
    await button("Выбрать места").waitFor();
    await p.goForward();
    await p.locator(".cabin").waitFor();
    await price(3350);
    for (const [width, height] of [
      [320, 568],
      [360, 740],
      [390, 844],
      [430, 800],
      [768, 1024],
      [820, 390],
      [821, 560],
      [1024, 768],
      [1440, 900],
    ]) {
      await p.setViewportSize({ width, height });
      assert(
        await cabin.locator(".chair").evaluateAll((buttons) =>
          buttons.every((el) => {
            const { width, height } = el.getBoundingClientRect();
            return width >= 44 && height >= 44;
          }),
        ),
      );
      for (const y of [0, 360, 4000]) {
        await p.evaluate((y) => scrollTo(0, y), y);
        await visible();
      }
      await p.locator(".dock-bags").click();
      await dialog.waitFor();
      assert(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      const rect = await button("Готово").boundingBox();
      assert(rect.y + rect.height <= height);
      await button("Закрыть").click();
      await price(3350);
    }
    await p.locator(".dock-bags").click();
    await dialog.getByLabel("Ручная кладь").last().uncheck();
    await button("Готово").click();
    await price(3350);
    await button("Списком").click();
    assert.equal(await trunk.count(), 0);
    await seat(8).click();
    await price(1600);
    await button("Схема").click();
    assert.equal(await seat(7).getAttribute("aria-pressed"), "true");
    assert.equal(await seat(8).getAttribute("aria-pressed"), "false");
    assert(await button("Продолжить").isDisabled());
    console.log(engine.name(), "route, score, dialogs, group, bags, dock OK");
  } finally {
    await b.close();
  }
}
