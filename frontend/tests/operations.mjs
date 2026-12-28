import {staffPin} from "./staffPin.mjs";
import { acceptDecision } from "./decide.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const b = await chromium.launch();
const base = process.env.MR_BASE;
assert(
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base) &&
    !base.endsWith(":5173"),
);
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
  if (role) await p.getByLabel(/PIN/).fill(staffPin(role));
  await p.locator("form button").first().click();
  return p;
}
try {
  const p = await login(2, "company/1", 390);
  await click(p, "Автопарк");
  await click(p, "Добавить автобус");
  await p
    .getByText(/Crafter длинная база/)
    .first()
    .click();
  await p.getByLabel("Госномер").fill("АУД70");
  await click(p, "Далее");
  await p.getByLabel("Место 7, ряд 3", { exact: true }).click();
  await click(p, "2 + 2");
  await p.getByLabel("Место 10, ряд 3", { exact: true }).waitFor();
  for (let i = 0; i < 4; i++) await click(p, "Далее");
  await click(p, "Сохранить версию");
  await acceptDecision(p);
  await p.getByText(/Версия № .* сохранена/).waitFor();
  await p.getByRole("button", { name: "Расписание", exact: true }).click();
  const day = new Date(
    Date.now() + 4 * 3600000 + Number(process.env.MR_DAY || 11) * 86400000,
  )
    .toISOString()
    .slice(0, 10);
  await p.getByLabel("Дата", { exact: true }).fill(day);
  const v = p.getByRole("combobox", { name: "Автобус" });
  const last = await v
    .locator("option")
    .filter({ hasText: "АУД70" })
    .last()
    .getAttribute("value");
  await v.selectOption(last);
  await p
    .getByRole("combobox", { name: "Водитель" })
    .selectOption({ label: "Артём" });
  await click(p, "Опубликовать в демо");
  await acceptDecision(p);
  await p.getByText("Сохранено").waitFor();
  console.log("edited third row and published");
  const q = await login(3, "company/1", 1440);
  await q.getByLabel("Календарь").fill(day);
  await click(q, "Бронь по звонку");
  await q.getByRole("button", { name: /Место 10,/ }).click();
  await q.getByLabel("Имя", { exact: true }).fill("Тест");
  await q
    .getByText(/Забронировать ·/)
    .first()
    .click();
  await acceptDecision(q);
  await q.locator(".person").first().waitFor({ state: "attached" });
  const trip = await q.locator(".driver h2+small").first().innerText();
  const r = await b.newPage({ viewport: { width: 360, height: 800 } });
  await r.goto(base + "/app/trip/" + trip.replace(/\D/g, ""));
  await click(r, "Выбрать место");
  const seat = r.getByRole("button", { name: /Место 10,/ });
  await seat.waitFor();
  assert(await seat.isDisabled());
  const info = await (
    await r.request.get(
      base + "/api/v1/trips/" + trip.replace(/\D/g, "") + "/availability",
    )
  ).json();
  assert.deepEqual(info.items[0].bus.rows[2], [7, 8, -1, 9, 10]);
  assert.equal(info.items[0].taken["10"], "taken");
  console.log("phone order visible on public plan");
  const id = trip.replace(/\D/g, "");
  const guest = await login(0, "profile", 390);
  await guest
    .getByText("Выйти", { exact: true })
    .first()
    .waitFor({ state: "attached" });
  await guest.goto(base + "/app/trip/" + id + "?pair=0-1&count=2");
  await click(guest, "Выбрать места");
  await click(guest, "Выбрать рядом");
  await guest.getByRole("button", { name: "Багаж", exact: true }).click();
  await guest
    .getByRole("button", { name: "Добавить чемодан · место 1", exact: true })
    .click();
  await guest.getByRole("button", { name: "Готово", exact: true }).click();
  await click(guest, "Продолжить");
  await guest.getByText("Заполнить пример").first().click();
  await guest.getByRole("button", { name: /^Далее · место/ }).click();
  await guest.getByText("Заполнить пример").last().click();
  await guest.getByText("Я получил разрешение", { exact: false }).click();
  assert.equal(await guest.locator(".checkout-summary .row").count(), 3);
  await click(guest, "Забронировать");
  await guest.locator(".review-person").last().waitFor();
  assert.equal(await guest.locator(".review-person").count(), 2);
  await guest.locator(".review-person button").first().click();
  await guest.getByText("Пассажир 1 из 2").waitFor();
  await click(guest, "Забронировать");
  await acceptDecision(guest, "Подтвердить бронь");
  await guest.getByText("Бронь подтверждена", { exact: true }).waitFor();
  const orderPath =
    base + "/api/v1/orders/" + new URL(guest.url()).pathname.split("/").at(-1);
  const group = await (await guest.request.get(orderPath)).json();
  assert.equal(group.total, info.items[0].price * 2 + 15000);
  assert.deepEqual(
    group.people.map((s) => s.seat),
    [1, 2],
  );
  const manifest = async () =>
    (await q.request.get(base + "/api/v1/trips/" + id + "/manifest")).json();
  const list = await manifest();
  assert.deepEqual(list.bus.rows, info.items[0].bus.rows);
  assert.equal(list.people.length, 3);
  assert.equal(
    list.people.filter((s) => s.seat !== 10).reduce((a, s) => a + s.fare, 0),
    group.total,
  );

  await guest.getByText("Отменить", { exact: true }).last().click();
  await acceptDecision(guest);
  await guest.getByText("Отменено", { exact: true }).first().waitFor();
  assert.equal(
    (await guest.request.get(orderPath).then((r) => r.json())).total,
    group.total - info.items[0].price,
  );
  assert.deepEqual(
    (await manifest()).people.map((s) => s.seat),
    [1, 10],
  );
  console.log("same bus: group with bag, fares, partial cancellation OK");
  await q.reload();
  await q.getByLabel("Календарь").fill(day);
  await q.getByText(group.people[0].code, { exact: false }).first().waitFor();
  await q.getByLabel("Задержка, мин").fill("40");
  await click(q, "Сообщить пассажирам");
  await acceptDecision(q);
  await q.getByText("Сохранено").first().waitFor();
  const denied = await q.request.get(base + "/api/v1/company?id=2");
  assert.equal(denied.status(), 403);
  console.log("delay and foreign carrier denial OK");
  const owner = await login(4, "company/1", 820);
  await click(owner, "Подписка");

  await owner.getByLabel("Одновременно на линии").fill("5");
  await owner.getByText(/Согласен · счёт/).click();
  await acceptDecision(owner);
  await owner
    .getByText(/Ожидает/)
    .first()
    .waitFor();
  const admin = await login(5, "admin", 1280);
  await click(admin, "Подписка");
  await click(admin, "Платёж получен");
  await acceptDecision(admin);
  await admin
    .getByText("Оплачен", { exact: true })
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
