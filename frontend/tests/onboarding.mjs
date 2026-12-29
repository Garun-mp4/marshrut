import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { staffPin } from "./staffPin.mjs";
import { acceptDecision } from "./decide.mjs";
const base = process.env.MR_BASE;
assert(/^http:\/\/localhost:\d+$/.test(base) && !base.endsWith(":5173"));
for (const engine of [chromium, webkit]) {
  const b = await engine.launch();
  const p = await b.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: engine === webkit ? "reduce" : "no-preference",
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.stack || e.message));
  p.setDefaultTimeout(10000);
  const shot = async (name) => {
    await p.evaluate(() => document.fonts.ready);
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      name,
    );
    if (engine === chromium)
      await p.screenshot({
        path: process.env.MR_LOCAL + "/modes-" + name + ".png",
        fullPage: true,
      });
  };
  async function login(page, phone, pin = "") {
    await page.goto(base + "/app/profile");
    await page.getByLabel("Телефон", { exact: true }).fill(phone);
    await page.getByText("Получить код", { exact: true }).click();
    await page
      .getByLabel("Код из СМС")
      .fill((await page.getByText(/Код в симуляторе/).innerText()).slice(-6));
    if (pin) await page.getByLabel(/PIN/).fill(pin);
    await page.locator("form button").first().click();
    await page.getByRole("heading", { name: "Мой профиль" }).waitFor();
  }
  try {
    const phone = "+79" + Date.now().toString().slice(-9);
    await login(p, phone);
    assert.equal(await p.locator(".mode-bar").count(), 0);
    assert.equal(await p.locator('a[href="/app/admin"]').count(), 0);
    await p.getByText("Стать водителем", { exact: true }).click();
    await p.getByLabel("Имя и фамилия").fill("Алексей Примеров");
    await p.getByLabel("Стаж вождения").fill("7");
    await p.getByLabel("Придумайте PIN").fill("7035");
    await p.getByLabel("Повторите PIN").fill("7035");
    await shot("registration");
    await p.getByText("Зарегистрироваться").click();
    await acceptDecision(p, "Стать водителем");
    await p.getByText(/Поздравляем/).waitFor();
    for (const width of [390, 320, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      await shot("success" + width);
    }
    await p.getByText("Перейти в панель водителя").click();
    await p.getByText("Нет назначенных рейсов").waitFor();
    await shot("home");
    await p.setViewportSize({ width: 320, height: 720 });
    const tabs = p.locator(".work-tabs a");
    assert.equal(await tabs.count(), 6);
    for (const width of [320, 700, 701, 1280]) {
      await p.setViewportSize({ width, height: 780 });
      let size;
      for (const [i, title] of [
        "Панель водителя",
        "Мои рейсы",
        "График",
        "Машины",
        "Финансы",
        "Настройки водителя",
      ].entries()) {
        await tabs.nth(i).click();
        await p
          .getByRole("heading", { name: title, exact: true })
          .first()
          .waitFor();
        await p.evaluate(() => document.fonts.ready);
        const box = await p.locator(".work-tabs").boundingBox();
        const bounds = [box.x, box.y, box.width, box.height];
        size ??= bounds;
        assert.deepEqual(
          bounds,
          size,
          engine.name() + " " + width + " " + title,
        );
        if (width === 320 || width === 1280)
          await shot("tab" + width + "-" + i);
      }
    }
    await p.setViewportSize({ width: 320, height: 720 });
    await p.goto(base + "/app");
    await p.waitForURL(base + "/app/driver");
    await p.locator(".mode-options").getByText("Пассажир").click();
    await p.waitForURL(base + "/app");
    await p.locator('.account[href="/app/profile"]').click();
    await p.getByText("Билеты и брони").waitFor();
    assert.equal(await p.getByText("Стать водителем").count(), 0);
    await p.goto(base + "/app/admin");
    await p.getByText("Нет доступа").waitFor();
    assert.equal(
      (await p.request.get(base + "/api/v1/platform")).status(),
      403,
    );
    const returning = await b.newPage();
    await login(returning, phone, "7035");
    await returning
      .locator(".mode-options")
      .getByText("Панель водителя")
      .click();
    await returning.locator(".work-tabs").waitFor();
    const admin = await b.newPage();
    await login(admin, "+70000000005", staffPin(5));
    await admin.getByText("Перейти в режим администратора").click();
    await admin.getByRole("heading", { name: "Платформа" }).waitFor();
    assert.equal(await admin.locator(".mode-options").count(), 0);
    await admin.getByText("Выйти из режима администратора").click();
    await admin.waitForURL(base + "/app/profile");
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      "onboarding, six driver tabs, returning user, admin OK",
    );
  } catch (error) {
    console.error((await p.locator("body").innerText()).slice(0, 600), errors);
    throw error;
  } finally {
    await b.close();
  }
}
