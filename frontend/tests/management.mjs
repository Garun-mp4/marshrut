import { staffPin } from "./staffPin.mjs";
import { acceptDecision } from "./decide.mjs";
// Owner and administrator sweep and a full 80-seat manifest, disposable API only.
import assert from "node:assert/strict";
import { webkit } from "playwright";
import { randomUUID } from "node:crypto";
const base = process.env.MR_BASE;
assert(/^http:\/\/localhost:\d+$/.test(base) && !base.endsWith(":5173"));
const b = await webkit.launch();
const api = base + "/api/v1/";
async function sign(role, path) {
  const p = await b.newPage({ viewport: { width: 390, height: 780 } });
  p.setDefaultTimeout(12500);
  await p.goto(base + "/app/" + path);
  await p.getByLabel("Выбрать демоаккаунт").selectOption("+7000000000" + role);
  await p.getByText("Получить код", { exact: true }).click();
  await p
    .getByLabel("Код из СМС")
    .fill((await p.getByText(/Код в симуляторе/).innerText()).slice(-6));
  if (role) await p.getByLabel(/PIN/).fill(staffPin(role));
  const done = p.waitForResponse((r) => r.url() === api + "auth/verify");
  await p.locator("form button").first().click();
  await done;
  return p;
}
async function post(p, name, data, status = 200) {
  const csrf = (await p.context().cookies(base)).find(
    (c) => c.name === "mr_csrf",
  ).value;
  const r = await p.request.post(api + name, {
    data,
    headers: { "X-CSRFToken": csrf, "Idempotency-Key": randomUUID() },
  });
  assert.equal(r.status(), status, name);
  return r.json();
}
const click = (p, t) =>
  p.getByRole("button", { name: t, exact: true }).first().click();
// The complete suite first creates a paid trip in e2e and a group in operations.
async function previousBookings(buyer) {
  const get = async (p, path) => {
    const r = await p.request.get(api + path);
    assert(r.ok());
    return r.json();
  };
  const past = await get(buyer, "orders");
  const paid = past.find((x) => x.people.length === 1 && x.people[0].paid);
  const partial = past.find(
    (x) => x.people.length === 2 && x.people[1].cancelled,
  );
  assert.equal(paid.total, 160000);
  await buyer.goto(base + "/app/orders/" + paid.id);
  await buyer.getByText("К оплате при посадке", { exact: true }).waitFor();
  await buyer.getByText("0 ₽", { exact: true }).waitFor();
  await buyer.getByText(/Стоимость поездки · 1\s600/).waitFor();
  await buyer.goto(base + "/app/orders/" + partial.id);
  await buyer.getByText("Отменено", { exact: true }).waitFor();
  assert.deepEqual(
    await buyer
      .locator(".inset h3")
      .allTextContents()
      .then((xs) => xs.map((x) => +x.replace(/\D/g, ""))),
    [1, 2],
  );
  console.log(
    "Old paid ride total and due = 1600 and 0, partial cancellation ordered correctly",
  );
  const dispatch = await sign(3, "company/1");
  await dispatch.getByLabel("Календарь").waitFor();
  const company = await get(dispatch, "company?id=1");
  const trip = company.trips
    .filter(
      (t) =>
        t.phase === "ready" &&
        t.stops[0].city === "Астрахань" &&
        t.bus.name.startsWith("Стандарт"),
    )
    // Keep this booking separate from the replacement exercised in road.mjs.
    .at(-2);
  await buyer.goto(base + "/app/trip/" + trip.id + "?pair=0-1&count=1");
  await click(buyer, "Выбрать место");
  const chair = buyer
    .getByRole("button", { name: /Место \d+,/ })
    .and(buyer.locator("button:enabled"))
    .first();
  await chair.click();
  await click(buyer, "Продолжить");
  await buyer.getByLabel(/Фамилия/).waitFor();
  assert.equal(
    await buyer.getByLabel(/Фамилия/).inputValue(),
    "Руслан Примеров",
  );
  await buyer
    .locator(".checkout-summary")
    .getByText(/Руслан Примеров/)
    .waitFor();
  await click(buyer, "Забронировать");
  await acceptDecision(buyer);
  await buyer.getByText("Бронь подтверждена", { exact: true }).waitFor();
  console.log("Autofill complete");
  const oid = buyer.url().split("/").at(-1);
  const o = await get(buyer, "orders/" + oid);
  const manifest = () => get(dispatch, "trips/" + trip.id + "/manifest");
  const seatId = o.first;
  const m = await manifest();
  await post(dispatch, "stop-events", {
    trip: trip.id,
    rev: m.rev,
    index: 0,
    kind: "ticket",
    seatId,
  });
  await buyer.reload();
  await buyer.getByText(/Билет перевозчика/).waitFor();

  await click(buyer, "Отменить");
  await acceptDecision(buyer, "Запросить возврат");
  await buyer.getByText("Ожидает возврата").waitFor();
  assert((await manifest()).people.find((p) => p.id === seatId).returning);
  await post(dispatch, "return-ticket", {
    trip: trip.id,
    seatId,
    reason: "Тестовый возврат",
  });
  await buyer.getByText(/Билет перевозчика .*возвращён/).waitFor();
  assert(!(await manifest()).people.some((p) => p.id === seatId));
  console.log(
    "Ticket issued, return pending, completed and removed from manifest",
  );
  await dispatch.close();
  await buyer.goto(base + "/app/profile");
}
try {
  const buyer = await sign(0, "profile");
  async function openPassengerData() {
    // The active trip loads above the profile buttons on narrow screens.
    if (process.argv.includes("history"))
      await buyer.locator(".current-trip").waitFor();
    await buyer.getByRole("button", { name: /^Данные пассажира/ }).click();
  }
  await openPassengerData();
  await click(buyer, "Заполнить пример");
  await click(buyer, "Сохранить");
  await acceptDecision(buyer);
  await buyer.getByText("Данные пассажира сохранены").waitFor();
  await buyer.reload();
  await openPassengerData();
  assert.equal(
    await buyer.getByLabel(/Фамилия/).inputValue(),
    "Руслан Примеров",
  );
  await click(buyer, "Закрыть");
  if (process.argv.includes("history")) await previousBookings(buyer);
  await openPassengerData();
  await click(buyer, "Удалить сохранённые данные");
  await click(buyer, "Удалить");
  await buyer.getByText("Данные пассажира удалены").waitFor();
  await buyer.goto(base + "/app/business");
  const company = "Учебный перевозчик " + Date.now().toString().slice(-5);
  await buyer.getByLabel("Название", { exact: true }).fill(company);
  await buyer
    .getByLabel("Сведения о перевозчике и маршруте")
    .fill("Северное направление");
  await click(buyer, "Отправить заявку");
  await acceptDecision(buyer);
  await buyer.getByText("Заявка на проверке").waitFor();
  const admin = await sign(5, "admin");
  const record = admin.locator(".ad-carrier").filter({ hasText: company });
  await record.click();
  const card = admin.getByRole("dialog", { name: "Карточка перевозчика" });
  await click(card, "Проверить заявку");
  await admin.locator(".decision-body textarea").fill("Проверка заявки");
  await acceptDecision(admin);
  await card.getByText("Северное направление", { exact: true }).waitFor();
  await click(card, "Одобрить");
  await admin.locator(".decision-body textarea").fill("Учебная заявка");
  await acceptDecision(admin);
  await card.getByText(/Подтверждён/).waitFor();
  await click(card, "Закрыть");
  await record.getByText(/Подтверждён/).waitFor();
  await buyer.reload();
  await buyer
    .getByText(company + " · Управление", { exact: false })
    .first()
    .waitFor({ state: "attached" });
  await buyer.goto(base + "/app/profile");
  await click(buyer, "Выйти");
  await click(buyer, "Остаться");
  assert(await buyer.evaluate(() => localStorage.mrAccount));
  await click(buyer, "Выйти");
  await acceptDecision(buyer, "Выйти");
  await buyer.waitForURL(base + "/app");
  assert.equal(await buyer.evaluate(() => localStorage.mrAccount), "");
  await buyer.close();
  const owner = await sign(4, "company/1");
  for (const tab of [
    "Справочник",
    "Подписка",
    "Отзывы",
    "Обращения",
    "Доставка",
    "Журнал",
    "Перевозчики",
  ]) {
    await click(admin, "Разделы");
    await click(admin.locator("dialog[open]"), tab);
    await admin.getByRole("heading", { name: tab, exact: true }).waitFor();
    assert(
      await admin.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      tab,
    );
  }
  await owner.getByRole("button", { name: "Разделы", exact: true }).waitFor();
  const companyTabs = await owner.locator(".co-tabs button").allTextContents();
  assert.equal(companyTabs.length, 11);
  for (const tab of companyTabs) {
    await click(owner, "Разделы");
    await click(owner.locator("dialog[open]"), tab);
    await owner.locator(".co-section-title").filter({ hasText: tab }).waitFor();
    assert.equal(
      await owner.locator(".co-tabs [aria-pressed=true]").first().textContent(),
      tab,
    );
    assert(
      await owner.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      tab,
    );
  }
  console.log(
    "WebKit profile, application, verification, company and admin tabs OK",
  );
  await admin.close();
  const data = await (await owner.request.get(api + "company?id=1")).json();
  const seats = Array.from({ length: 80 }, (_, i) => i + 1);
  const rows = Array.from({ length: 20 }, (_, i) => [
    i * 4 + 1,
    i * 4 + 2,
    -1,
    i * 4 + 3,
    i * 4 + 4,
  ]);
  const { id: vehicle } = await post(owner, "company/vehicle", {
    carrier: 1,
    spec: {
      name: "Большой · ДЕМО80",
      count: 80,
      rows,
      quota: seats,
      units: 80,
      mass: 800000,
      bagPrice: 15000,
    },
  });
  const day = new Date(
    Date.now() + 4 * 3600000 + Number(process.env.MR_LONG_DAY || 21) * 86400000,
  )
    .toISOString()
    .slice(0, 10);
  const { id } = await post(owner, "company/publish", {
    carrier: 1,
    spec: {
      vehicle,
      driver: data.members.find(
        (x) => x.role === "driver" && x.user__name === "Тимур",
      ).user_id,
      from: day,
      fares: { "0-1": 175000 },
      stops: data.stops
        .slice(0, 2)
        .map((s, i) => ({ id: s.id, time: i ? "16:00" : "10:00" })),
    },
  });
  for (let n = 0; n < 80; n += 16)
    await post(owner, "trips/" + id + "/phone-orders", {
      a: 0,
      b: 1,
      items: seats.slice(n, n + 16).map((seat) => ({ seat, bags: 1 })),
      phone: "70000000000",
      name: "Тест",
    });
  await owner.close();
  const driver = await sign(1, "driver");
  await driver.locator(".ticket").first().waitFor();
  const requests = [];
  driver.on("request", (r) => {
    if (r.url().includes("/manifest")) requests.push(Date.now());
  });
  await driver.goto(base + "/app/driver/" + id);
  const people = driver.locator(".driver .r-people .person");
  await people.nth(79).waitFor();
  assert.equal(await people.count(), 80);
  const ms = await driver.evaluate(() => Math.round(performance.now()));
  await people.nth(79).scrollIntoViewIfNeeded();
  const status = driver.locator(".driver .r-bar");
  assert.equal((await status.boundingBox()).y, 0);
  assert(
    await driver.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  await driver.screenshot({ path: "../.local/check/full-manifest.png" });
  await driver.waitForResponse((r) => r.url().includes("/manifest"));
  assert.equal(requests.length, 2);
  console.log("80 seats open", ms, "ms, poll", requests[1] - requests[0], "ms");
  await driver.setViewportSize({ width: 820, height: 390 });
  assert.equal(
    await status.evaluate((el) => getComputedStyle(el).position),
    "static",
  );
  // Simulate a phone on an HTTP LAN origin without the secure-context APIs.
  await driver.addInitScript(() => {
    Object.defineProperty(navigator, "locks", { value: undefined });
    Object.defineProperty(crypto, "randomUUID", { value: undefined });
  });
  await driver.setViewportSize({ width: 320, height: 568 });
  await driver.reload();
  await driver.getByText("Только онлайн", { exact: true }).waitFor();
  await driver.getByLabel(/Номер места,/).fill("80");
  await people.getByText("80", { exact: true }).waitFor();
  assert.equal(await people.count(), 1);
  for (const name of ["На посадке", "Сел", "Принять оплату"]) {
    await click(driver, name);
    await acceptDecision(driver);
  }
  await people.getByText("✓ Оплачено").waitFor();
  const verified = await (
    await driver.request.get(api + "trips/" + id + "/manifest")
  ).json();
  assert.deepEqual(
    verified.people.filter((p) => p.board && p.paid).map((p) => p.seat),
    [80],
  );
  console.log("Online-only driver, seat 80 and payment verified on server");
} finally {
  await b.close();
}
