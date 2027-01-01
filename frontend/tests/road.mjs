import { signIn } from "./login.mjs";
import { acceptDecision } from "./decide.mjs";
// On a disposable demo, park a real driver tab offline at the second stop.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const base = process.env.MR_BASE;
assert(/^http:\/\/localhost:\d+$/.test(base) && !base.endsWith(":5173"));
const browser = await chromium.launch();
const url = base + "/api/v1/";
const click = (p, t) => p.getByText(t, { exact: true }).first().click();
async function post(p, name, data, status = 200) {
  const csrf = (await p.context().cookies(base)).find(
    (c) => c.name === "mr_csrf",
  ).value;
  const r = await p.request.post(url + name, {
    data,
    headers: { "X-CSRFToken": csrf, "Idempotency-Key": randomUUID() },
  });
  const body = await r.json();
  assert.equal(r.status(), status, name + " " + (body.error || ""));
  return body;
}
async function login(i) {
  const p = await browser.newPage({ viewport: { width: 360, height: 720 } });
  p.setDefaultTimeout(12000);
  await p.goto(base + "/app/profile");
  await signIn(p, i);
  await p
    .getByText("Выйти", { exact: true })
    .first()
    .waitFor({ state: "attached" });
  return p;
}
try {
  const d = await login(1),
    p = await login(0),
    dispatch = await login(3);
  const trips = await (await d.request.get(url + "driver")).json();
  const t = trips
    .filter((t) => t.stops.length === 4 && t.phase === "ready")
    .at(-2);
  const trip = t.id;
  const read = async (page, path) =>
    (await page.request.get(url + path)).json();
  const order = (id) => read(p, "orders/" + id);
  const manifest = () => read(dispatch, "trips/" + trip + "/manifest");
  async function waitOrder(id, status, page = p) {
    for (let i = 0; i < 60; i++) {
      const x = await read(page, "orders/" + id);
      if (x.status === status) return x;
      await page.waitForTimeout(250);
    }
    throw Error("No " + status + " for " + id);
  }
  async function buy(seat, page = p) {
    const h = await post(page, "holds", {
      trip,
      a: 1,
      b: 3,
      items: [{ seat }],
      price: 135000,
    });
    await post(page, "orders", {
      trip,
      order: h.id,
      people: [
        {
          seat,
          self: true,
          name: "Проверка Демо",
          birth: "1990-01-02",
          type: "пример",
          number: "sample",
          country: "Россия",
          gender: "М",
        },
      ],
    });
    await post(page, "orders/" + h.id + "/payments", { amount: h.total });
    return waitOrder(h.id, seat === 7 ? "confirmed" : "waiting", page);
  }
  const original = await buy(7);
  assert.equal(original.status, "confirmed");
  await d.goto(base + "/app/driver/" + trip);
  await d.locator(".person").first().waitFor();
  await d.evaluate(() => navigator.serviceWorker.ready);
  await click(d, "На посадке");
  await acceptDecision(d);
  await click(d, "Сел");
  await acceptDecision(d);
  await click(d, "Закрыть посадку");
  await acceptDecision(d);
  await click(d, "Выехал");
  await acceptDecision(d);
  await d.getByText("Прибыл", { exact: true }).waitFor();
  // The next action is optimistic. Wait for the server acknowledgement
  // before taking the driver offline and creating connecting bookings.
  await d
    .getByRole("button", { name: /Очередь пуста/ })
    .first()
    .waitFor();
  assert.equal((await manifest()).state.phase, "road");
  await d.context().setOffline(true);
  const second = await login("71110000007");
  const a = await buy(3, second),
    b = await buy(4);
  assert.equal(a.status, "waiting");
  assert.equal(b.status, "waiting");
  const done = d.waitForResponse(
    (r) =>
      r.url().endsWith("/manifest-receipts") &&
      r.request().postDataJSON().order === b.id &&
      r.status() === 200,
  );
  await d.context().setOffline(false);
  await done;
  assert.equal(
    (await waitOrder(a.id, "confirmed", second)).status,
    "confirmed",
  );
  assert.equal((await waitOrder(b.id, "confirmed")).status, "confirmed");
  await d
    .getByText((await order(b.id)).people[0].code, { exact: false })
    .first()
    .waitFor({ state: "attached" });
  await d.context().setOffline(true);
  const late = await buy(6);
  const snap = await manifest();
  assert.deepEqual(snap.state.waiting, [late.id]);
  await click(d, "Прибыл");
  await acceptDecision(d);
  await d
    .getByText(/Не отправлено 1/)
    .first()
    .waitFor();
  const calls = [];
  d.on("request", (r) => {
    if (r.url().includes("/api/v1/"))
      calls.push(r.url().split("?")[0].split("/").at(-1));
  });
  const sent = d.waitForResponse(
    (r) => r.url().endsWith("/sync") && r.status() === 200,
  );
  await d.context().setOffline(false);
  await sent;
  await d
    .getByRole("button", { name: /Очередь пуста/ })
    .first()
    .waitFor();
  assert(
    calls.indexOf("sync") >= 0 &&
      calls.indexOf("sync") < calls.indexOf("manifest"),
  );
  assert(!calls.includes("manifest-receipts"));
  await post(
    d,
    "manifest-receipts",
    {
      trip,
      order: late.id,
      assignment: snap.assignment,
      rev: snap.rev,
      device: await d.evaluate(() => localStorage.device),
    },
    409,
  );
  assert.equal((await order(late.id)).status, "expired");
  assert.equal((await order(original.id)).status, "confirmed");
  const after = await manifest();
  assert.equal(after.people.filter((s) => s.seat === 7).length, 2);
  assert.equal(after.people.filter((s) => s.seat === 6).length, 0);
  console.log(
    "road: adjacent 7, two receipts, arrival before manifest, late receipt rejected",
  );
  // On a direct service, the same number now means a last-row seat.
  const company = await read(dispatch, "company?id=1");
  const direct = company.trips
    .filter(
      (x) =>
        x.stops[0].city === "Астрахань" &&
        !x.rehearsal &&
        x.phase === "ready" &&
        x.bus.name.startsWith("Стандарт"),
    )
    .at(-1);
  const id = direct.id;
  const hold = await post(p, "holds", {
    trip: id,
    a: 0,
    b: 1,
    items: [{ seat: 7, bags: 3 }],
    total: 190000,
  });
  const h = await post(p, "orders", {
    trip: id,
    order: hold.id,
    people: [
      {
        seat: 7,
        self: true,
        name: "Проверка Демо",
        birth: "1990-01-02",
        type: "пример",
        number: "sample",
        country: "Россия",
        gender: "М",
      },
    ],
  });
  await post(p, "orders/" + h.id + "/payments", { amount: h.total });
  await waitOrder(h.id, "confirmed");
  await p.goto(base + "/app/orders/" + h.id);
  await dispatch.goto(base + "/app/company/1");
  await dispatch.getByLabel("Календарь").fill(direct.day);
  await dispatch
    .locator(".triptab")
    .filter({ hasText: "№ " + id })
    .click();
  await dispatch
    .getByText((await order(h.id)).people[0].code, { exact: false })
    .first()
    .waitFor();
  await dispatch
    .getByRole("combobox", { name: "Замена автобуса" })
    .selectOption(
      String(
        company.vehicles.find((v) => v.spec.name.startsWith("Компакт")).id,
      ),
    );
  await click(dispatch, "Проверить перенос");
  await acceptDecision(dispatch);
  await dispatch.getByText(/Не хватает кресел или багажника/).waitFor();
  await dispatch.getByText(/№ 7 → 7 · Ждём ответа/).waitFor();
  await dispatch.getByText(/№ 3 → 3 · Согласовано/).waitFor();
  assert(
    await dispatch
      .getByRole("button", { name: "Перенести", exact: true })
      .isDisabled(),
  );
  await p.goto(base + "/app/orders");
  const change = p.locator(
    'a.reply-link[href="/app/orders/' + h.id + '#replacement"]',
  );
  await change.click();
  await p.locator(".seat-actions.reply-needed:focus").waitFor();
  await p.getByText(/Компакт.*ряд 3 .*последний/).waitFor();
  await click(p, "Отказаться");
  await acceptDecision(p);
  await dispatch.getByText(/№ 7 → 7 · Отказ/).waitFor();
  await click(dispatch, "Отменить проект");
  await acceptDecision(dispatch);
  await dispatch
    .getByText("Отменить проект", { exact: true })
    .waitFor({ state: "detached" });
  const detail = await order(h.id);
  assert.equal(detail.trip.vehicleId, direct.vehicleId);
  assert.equal(detail.people[0].active, true);
  assert.equal(detail.people[0].seat, 7);
  console.log(
    "transfer: same, last row, short, refusal and original booking OK",
  );
} finally {
  await browser.close();
}
