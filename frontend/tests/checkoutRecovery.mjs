// Run against a separate Preview. All mutations and session changes are simulated.
import assert from "node:assert/strict";
import { chromium, webkit, firefox } from "playwright";

const base = process.env.MR_BASE;
assert(
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base) &&
    !base.endsWith(":5173"),
);
const day = new Date(Date.now() + 28 * 3600000).toISOString().slice(0, 10);

for (const engine of [chromium, webkit, firefox]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 810 },
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    const button = (name) =>
      page
        .getByRole("button", { name, exact: typeof name === "string" })
        .first();
    const trips = await (
      await page.request.get(base + "/api/v1/trips?date=" + day)
    ).json();
    const trip = { ...trips.items[0], taken: {}, free: 10, error: "" };
    assert(trip.id);
    let signed = false,
      busy = false;
    const writes = { holds: [], orders: [] };
    const hold = {
      id: "test-order",
      first: 1,
      total: trip.price,
      status: "hold",
    };
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.split("/v1/")[1];
      const send = (json) => route.fulfill({ json });
      if (path === "me")
        return send(
          signed
            ? {
                id: 17,
                name: "Пример",
                phone: "70000000000",
                prefs: {},
                roles: [
                  { role: "driver", carrier_id: 1, carrier__name: "Пример" },
                ],
                profile: {},
              }
            : {},
        );
      if (path === "auth/challenges") {
        await gate;
        return send({ id: "simulation", demo: "123456" });
      }
      if (path === "auth/verify") {
        signed = true;
        return send({ id: 17 });
      }
      if (request.method() === "POST") {
        if (!Object.hasOwn(writes, path)) {
          errors.push("Unexpected POST " + path);
          return send({});
        }
        const attempts = writes[path];
        attempts.push([
          request.headers()["idempotency-key"],
          request.postData(),
        ]);
        if (path === "holds") busy = true;
        if (attempts.length === 1) return route.abort();
        if (attempts.length === 2)
          return route.fulfill({ status: 200, body: '{"id":' });
        const now = Date.now() - 600000;
        return send(
          path === "holds"
            ? {
                ...hold,
                now: new Date(now).toISOString(),
                expires: new Date(now + 299000).toISOString(),
              }
            : { ...hold, status: "confirmed" },
        );
      }
      if (path === "cities") return send(["Астрахань", "Кизляр"]);
      if (path === "shifts") return send({ user: 17, items: [] });
      if (path.startsWith("trips"))
        return send({ items: [{ ...trip, taken: busy ? { 7: "hold" } : {} }] });
      if (path.startsWith("orders/")) return route.abort();
      return send({});
    });
    await page.goto(base + "/app/profile");
    await button("Получить код").click();
    assert(await page.getByLabel("Выбрать демоаккаунт").isDisabled());
    release();
    await button("Вставить код").click();
    await page
      .locator("form")
      .getByRole("button", { name: "Войти", exact: true })
      .click();
    await page.locator(".feed-entry").waitFor();
    await page.goto(base + "/app/shifts");
    await page.waitForURL("**/app/shifts?carrier=1");
    await page.getByText("Смен пока нет").waitFor();
    await page.goto(base + "/app/waitlist");
    await page.getByText("Выберите рейс для ожидания").waitFor();
    await page.goto(base + "/app?date=" + day);
    await button(/Фильтры/).click();
    await page.getByLabel("Цена за место до").fill("5000");
    await button("Применить").click();
    await page.locator(".active-filters button").waitFor();
    await page.reload();
    await page.locator(".active-filters button").waitFor();
    await page.locator(".trip-link").first().click();
    await button("Выбрать место").click();
    await button(/Место 7,/).click();
    await button("Продолжить").click();
    await button("Повторить удержание").waitFor();
    const updated = page.waitForResponse((r) =>
      r.url().includes("/availability"),
    );
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await updated;
    await button("Повторить удержание").click();
    await button("Повторить удержание").click();
    await button("Заполнить пример").click();
    assert.match(await page.getByRole("timer").first().innerText(), /4:\d\d/);
    await button("Забронировать").click();
    await button("Подтвердить бронь").click();
    await button("Повторить подтверждение").click();
    await button("Повторить подтверждение").click();
    await page.waitForURL("**/app/orders/test-order");
    for (const attempts of Object.values(writes)) {
      assert.equal(attempts.length, 3);
      assert(attempts[0][0]);
      assert.deepEqual(attempts[0], attempts[1]);
      assert.deepEqual(attempts[0], attempts[2]);
    }
    await page.goBack();
    busy = false;
    await page.goto(base + "/app/trip/" + trip.id + "?pair=0-1");
    await button("Выбрать место").click();
    await button(/Место 7,/).click();
    await button("Продолжить").click();
    await button("Заполнить пример").click();
    await button("Забронировать").click();
    await page.getByRole("dialog").waitFor();
    signed = false;
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await page.getByRole("dialog").waitFor({ state: "detached" });
    assert.equal(await page.getByText(/DEMO-000/).count(), 0);
    assert.deepEqual(errors, []);
    console.log(engine.name(), "login, filters, retry, clock, expiry OK");
  } finally {
    await browser.close();
  }
}
