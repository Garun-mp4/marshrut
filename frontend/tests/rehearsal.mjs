import { localHttp } from "./localHttp.mjs";
// Only the new disposable demo from --demo --smoke. No LAN listener.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { acceptDecision } from "./decide.mjs";
const [, , port, company, trip] = process.argv;
assert(
  process.env.MR_DEMO_HOST === "marshrut.test" &&
    process.env.MR_PG_PORT &&
    process.env.MR_PG_PORT !== "55437",
);
const base = "http://marshrut.test:" + Number(port);
const browser = await chromium.launch();
const errors = [];
async function login(path, role) {
  const p = await browser.newPage({ viewport: { width: 320, height: 700 } });
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => errors.push(e.message));
  await localHttp(p, "http://127.0.0.1:" + port);
  await p.goto(base + path);
  assert(
    await p.evaluate(
      () => !isSecureContext && !navigator.locks && !crypto.subtle,
    ),
  );
  await p.getByLabel("Телефон", { exact: true }).fill("+7000000000" + role);
  await click(p, "Получить код");
  await p
    .getByLabel("Код из СМС")
    .fill((await p.getByText(/Код в симуляторе/).innerText()).slice(-6));
  if (role) await p.getByLabel(/PIN/).fill("2718");
  await p.locator("form button").first().click();
  await p.locator(role ? ".work-account" : ".feed-entry").waitFor();
  return p;
}
const click = (p, name) => p.getByText(name, { exact: true }).first().click();
try {
  const p = await login("/app/notices", 0);
  await p.getByText("Задержку сняли", { exact: true }).waitFor();
  const another = await login("/app/notices?filter=reply", 0);
  await another.getByText("Замена автобуса", { exact: true }).waitFor();
  await p.bringToFront();
  const all = p.getByRole("button", { name: "Прочитать все" });
  await all.focus();
  await p.keyboard.press("Enter");
  await p.getByRole("dialog").waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("dialog").waitFor({ state: "detached" });
  assert(await all.evaluate((e) => document.activeElement === e));
  await click(p, "Нужен ответ");
  await click(p, "Замена автобуса");
  await click(p, "Отказаться");
  await acceptDecision(p);
  await p
    .getByText(/Прежняя бронь сохранена/)
    .first()
    .waitFor();
  await another.bringToFront();
  await another
    .getByText("Сейчас отвечать не нужно")
    .waitFor({ timeout: 18000 });
  await p.bringToFront();
  await p.goBack();
  await p.getByText("Сейчас отвечать не нужно").waitFor();
  await click(p, "Все");
  await click(p, "Замена автобуса");
  await p
    .getByText(/Прежняя бронь сохранена/)
    .first()
    .waitFor();
  assert.equal(await p.getByText("Согласен", { exact: true }).count(), 0);
  const m = await login("/app/company/" + company, 3);
  await click(m, "Разделы");
  await m.getByRole("button", { name: "Смены", exact: true }).click();
  await m.locator(".feed-item").filter({ hasText: "Недостача" }).waitFor();
  await m.getByLabel("Водитель, номер рейса или маршрут").fill("Георгий");
  await m
    .locator(".feed-item")
    .filter({ hasText: "Недостача" })
    .waitFor({ state: "detached" });
  await m.locator(".feed-item").filter({ hasText: "Георгий" }).click();
  await m.getByText(/При закрытии.*1\s450/).waitFor();
  await m.getByText(/С учётом корректировок.*1\s300/).waitFor();
  await m.getByRole("button", { name: /Операции ·/ }).click();
  await m.getByText("Частичный возврат после закрытия").waitFor();
  await m.screenshot({
    path: "../.local/dispatcher-operation.png",
    animations: "disabled",
  });
  await click(m, "Исправить или вернуть деньги");
  await m.getByLabel("Причина", { exact: true }).fill("Проверка");
  await m.getByLabel("Фактически возвращено, ₽").fill("1");
  await click(m, "Записать возврат");
  await m.locator(".decision-accept").waitFor();
  await m.keyboard.press("Escape");
  assert.equal(
    await m.getByLabel("Фактически возвращено, ₽").inputValue(),
    "1",
  );
  await m.keyboard.press("Escape");
  await m.reload();
  await m.locator(".co-section-title").filter({ hasText: "Смены" }).waitFor();
  await m.locator(".feed-item").filter({ hasText: "Георгий" }).click();
  await m.getByText(/С учётом корректировок.*1\s300/).waitFor();
  await click(m, "Все смены");
  const second = await login("/app/company/" + company, 3);
  await click(second, "Разделы");
  await second.getByRole("button", { name: "Смены", exact: true }).click();
  for (const page of [m, second]) {
    await page.locator(".feed-item").filter({ hasText: "Недостача" }).click();
    await page
      .getByLabel("Итог проверки и ответственный")
      .fill("Сверено вручную");
    await click(page, "Завершить сверку");
    await page.locator(".decision-accept").waitFor();
  }
  await acceptDecision(m);
  await m.getByText(/При закрытии/).waitFor();
  const stale = second.waitForResponse(
    (r) =>
      r.url().endsWith("/api/v1/shifts") && r.request().method() === "POST",
  );
  await acceptDecision(second);
  assert.equal((await stale).status(), 409);
  await second.getByText(/При закрытии/).waitFor();
  await second.getByText(/Смена изменилась/).waitFor();
  console.log(
    "Two passenger sessions, dispatcher filters and concurrent settlement OK",
  );
  const secure = "http://127.0.0.1:" + port;
  const d = await browser.newPage({ viewport: { width: 390, height: 844 } });
  d.on("pageerror", (e) => errors.push(e.message));
  d.setDefaultTimeout(12000);
  await d.goto(secure + "/app/driver/" + trip);
  await d.getByLabel("Телефон", { exact: true }).fill("+71120000022");
  await click(d, "Получить код");
  await d
    .getByLabel("Код из СМС")
    .fill((await d.getByText(/Код в симуляторе/).innerText()).slice(-6));
  await d.getByLabel(/PIN/).fill("2718");
  await d.locator("form button").first().click();
  await d.getByRole("button", { name: /Очередь пуста/ }).waitFor();
  await d.evaluate(() => navigator.serviceWorker.ready);
  await d.context().setOffline(true);
  for (const label of ["На посадке", "Сел", "Принять оплату"]) {
    await click(d, label);
    await acceptDecision(d);
  }
  await d
    .getByText(/Не отправлено 3/)
    .first()
    .waitFor();
  const shifts = secure + "/app/shifts?carrier=" + company;
  await d.goto(shifts);
  await d.getByText(/В очереди · 3/).waitFor();
  await d.getByText(/По ведомости.*1\s450/).waitFor();
  assert.equal(await d.getByText("Закрыть смену", { exact: true }).count(), 0);
  await d.context().setOffline(false);
  await click(d, "Синхронизировать");
  const shift = d.locator(".feed-item").filter({ hasText: "Рейсы № " + trip });
  await shift.click();
  await d.getByLabel(/Факт.*Наличные/).fill("1400");
  await d.getByLabel(/Факт.*Карта/).fill("0");
  await d.reload();
  await shift.click();
  assert.equal(await d.getByLabel(/Факт.*Наличные/).inputValue(), "1400");
  await d.context().setOffline(true);
  await d.reload();
  await d.getByText(/Очередь на этом устройстве пуста/).waitFor();
  await shift.click();
  await d
    .getByText(/Недостача/)
    .first()
    .waitFor();
  await d.getByText(/Предварительные данные/).waitFor();
  console.log(
    "Offline shift, queued amount, replay, persisted draft and cached report OK",
  );
  assert.deepEqual(errors, []);
  console.log(
    "LAN HTTP fallback, keyboard, stale offer, original booking and late correction OK",
  );
} finally {
  await browser.close();
}
