import { chromium } from "playwright";
import assert from "node:assert/strict";

const b = await chromium.launch();
const base = "http://localhost:5173";
let current;
const click = (p, t) => p.getByText(t, { exact: true }).first().click();
async function login(role, path, width) {
  const p = await b.newPage({ viewport: { width, height: 900 } });
  current = p;
  p.setDefaultTimeout(9500);
  p.on("pageerror", console.error);
  await p.goto(base + "/app/" + path);
  await p.getByLabel("Выбрать демоаккаунт").selectOption("+7000000000" + role);
  await click(p, "Получить код");
  const code = (await p.getByText(/Код в симуляторе/).innerText()).slice(-6);
  await p.getByLabel("Код из СМС").fill(code);
  await p.getByLabel(/PIN/).fill("2718");
  await p.locator("form button").first().click();
  return p;
}
try {
  const p = await login(2, "company/1", 390);
  await click(p, "Автопарк");
  await p.getByLabel("Модель и номер").fill("Демо · № 70");
  p.once("dialog", (d) => d.accept("70"));
  await p.locator(".editrow").nth(2).getByText("7", { exact: true }).click();
  await click(p, "Сохранить новую машину");
  await p.getByText("Сохранено").waitFor();
  await p.getByRole("button", { name: "Расписание", exact: true }).click();
  const day = new Date(Date.now() + 11 * 86400000).toISOString().slice(0, 10);
  await p.getByLabel("Дата", { exact: true }).fill(day);
  const v = p.getByRole("combobox", { name: "Автобус" });
  const last = await v.locator("option").last().getAttribute("value");
  await v.selectOption(last);
  await p
    .getByRole("combobox", { name: "Водитель" })
    .selectOption({ label: "Артём" });
  await click(p, "Опубликовать в демо");
  await p.getByText("Сохранено").waitFor();
  console.log("edited third row and published");
  const q = await login(3, "company/1", 1440);
  await q.getByLabel("Календарь").fill(day);
  await click(q, "Бронь по звонку");
  await q.getByRole("button", { name: /Место 70,/ }).click();
  await q.getByLabel("Имя", { exact: true }).fill("Тест");
  await q
    .getByText(/Забронировать ·/)
    .first()
    .click();
  await q.locator(".person").first().waitFor();
  const trip = await q.locator(".driver h2+small").first().innerText();
  const r = await b.newPage({ viewport: { width: 360, height: 800 } });
  await r.goto(base + "/app/trip/" + trip.replace(/\D/g, ""));
  const seat = r.getByRole("button", { name: /Место 70,/ });
  await seat.waitFor();
  assert(await seat.isDisabled());
  console.log("phone order visible on public plan");
  await q.getByLabel("Задержка, мин").fill("40");
  await click(q, "Сообщить пассажирам");
  await q.getByText("Сохранено").first().waitFor();
  const denied = await q.request.get(base + "/api/v1/company?id=2");
  assert.equal(denied.status(), 403);
  console.log("delay and foreign carrier denial OK");
  const owner = await login(4, "company/1", 820);
  await click(owner, "Подписка");
  owner.once("dialog", (d) => d.accept());
  await owner.getByLabel("Одновременно на линии").fill("5");
  await owner.getByText(/Согласен · счёт/).click();
  await owner
    .getByText(/Ожидает/)
    .first()
    .waitFor();
  const admin = await login(5, "admin", 1280);
  await click(admin, "Подписка");
  await click(admin, "Платёж получен");
  await admin
    .getByText(/Оплачен/)
    .first()
    .waitFor();
  console.log("owner invoice and administrator reconciliation OK");
} catch (error) {
  console.error(error.message);
  console.log((await current.locator("body").innerText()).slice(-950));
  process.exitCode = 1;
} finally {
  await b.close();
}
