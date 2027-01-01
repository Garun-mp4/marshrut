import { signIn, fixture } from "./login.mjs";
import { localHttp } from "./localHttp.mjs";
import assert from "node:assert/strict";
import { chromium, webkit, firefox } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { acceptDecision } from "./decide.mjs";
const base = process.env.MR_BASE,
  py = process.env.MR_PY;
assert(
  /^http:\/\/localhost:\d+$/.test(base) &&
    !base.endsWith(":5173") &&
    process.env.MR_PG_PORT !== "55437" &&
    process.env.MR_PG_PORT,
);
const demo = (...args) =>
  execFileSync(py, ["../backend/manage.py", "feature_demo", ...args], {
    encoding: "utf8",
  });
const ride = JSON.parse(demo("--days", process.env.MR_REHEARSAL || "23"));
const dir = "../.local/three";
mkdirSync(dir, { recursive: true });
const click = (p, text) => p.getByText(text, { exact: true }).first().click();
const get = async (p, path) => {
  const r = await p.request.get(base + "/api/v1/" + path);
  assert(r.ok(), path);
  return r.json();
};
const b = await chromium.launch();
let last;
const errors = [];
async function page(browser, storageState) {
  const p = (last = await browser.newPage({
    viewport: { width: 390, height: 844 },
    storageState,
  }));
  p.setDefaultTimeout(11000);
  p.on("pageerror", (e) => errors.push(e.message));
  return p;
}
async function login(n, path) {
  const p = await page(b);
  await p.goto(base + path);
  await signIn(
    p,
    n === 1
      ? "7112000" + (process.env.MR_REHEARSAL || "23").padStart(4, "0")
      : n === 0
        ? "71110000002"
        : n,
  );
  await p.locator(n ? ".work-account" : ".feed-entry").waitFor();
  return p;
}
const action = async (p, text) => {
  last = p;
  if (text === "Вышел" || text === "Сел")
    await p
      .getByRole("button", { name: text, exact: true, disabled: false })
      .first()
      .click();
  else await click(p, text);
  await acceptDecision(p);
};
async function shot(p, name) {
  await p.evaluate(async () => {
    await document.fonts.ready;
  });
  await p.waitForTimeout(180);
  await p.screenshot({
    path: dir + "/" + name + ".png",
    animations: "disabled",
  });
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    name,
  );
}
async function matrix(p, name) {
  for (const w of [320, 390, 700, 701, 820, 821, 1280]) {
    await p.setViewportSize({ width: w, height: 844 });
    await shot(p, name + w);
  }
  await p.setViewportSize({ width: 390, height: 844 });
}
try {
  const url = "/app?date=" + ride.date;
  if (process.env.MR_DEMO_HOST === "marshrut.test") {
    const lan = await chromium.launch();
    try {
      const phone = await page(lan);
      await localHttp(phone, base);
      await phone.goto(base.replace("localhost", "marshrut.test") + url);
      assert(
        await phone.evaluate(
          () => !isSecureContext && !navigator.locks && !crypto.subtle,
        ),
      );
      await click(phone, "Лист ожидания");
      await signIn(phone, "71110000004");
      await phone.getByText("Встать в очередь", { exact: true }).waitFor();
      await phone.goto(
        base.replace("localhost", "marshrut.test") + "/app/notices",
      );
      await phone.getByText(/Здесь появятся изменения/).waitFor();
      await shot(phone, "empty-http");
      console.log(
        "HTTP without secure APIs, login, full trip and empty feed OK",
      );
    } finally {
      await lan.close();
    }
  }
  const p = await page(b);
  await p.goto(base + url);
  await click(p, "Лист ожидания");
  await signIn(p, "71110000" + String(ride.id).padStart(3, "0"));
  await p.getByRole("heading", { name: "Лист ожидания" }).waitFor();
  await shot(p, "join");
  await p.getByLabel("Багаж до 10 кг").fill("1");
  await click(p, "Встать в очередь");
  await p
    .getByRole("dialog")
    .getByText(/до 10 кг × 1/)
    .waitFor();
  await p.keyboard.press("Escape");
  assert.equal(await p.getByLabel("Багаж до 10 кг").inputValue(), "1");
  await p.getByLabel("Багаж до 10 кг").fill("0");
  await click(p, "Встать в очередь");
  await p.keyboard.press("Escape");
  assert.equal((await get(p, "waitlist")).items.length, 0);
  await action(p, "Встать в очередь");
  await p.getByText("В листе ожидания", { exact: true }).waitFor();
  const mine = (await get(p, "waitlist")).items[0];
  assert.equal(mine.state, "queued");
  await p.goto(base + "/app/orders");
  await p.getByText("В листе ожидания", { exact: true }).waitFor();
  assert.equal(await p.getByText("Активных поездок нет").count(), 0);
  await p.getByText("В листе ожидания", { exact: true }).click();
  await click(p, "Изменить заявку");
  await p.getByLabel("Багаж до 10 кг").fill("1");
  await click(p, "Изменить заявку");
  await p.keyboard.press("Escape");
  await click(p, "Назад");
  assert.equal((await get(p, "waitlist")).items.length, 1);
  const manager = await login(3, "/app/company/" + ride.company);
  await manager.getByLabel("Календарь").fill(ride.date);
  await manager.getByText(/Заявок · 2/).waitFor();
  await manager
    .getByLabel(/Действия · место 7 /)
    .first()
    .click();
  await action(manager, "Отменить по звонку");
  await manager.getByText(/Предложений · 1/).waitFor();
  assert.equal((await get(p, "waitlist")).items[0].state, "queued");
  console.log("Two requests, first exclusive offer");
  demo("--expire-demo", String(ride.id));
  const offered = (await get(p, "waitlist")).items[0];
  assert.equal(offered.state, "offered");
  assert.deepEqual(offered.offer.numbers, [7]);
  await p.goto(base + "/app/notices");
  await p.getByText("Освободились места").waitFor();
  await click(p, "Прочитать все");
  await p.keyboard.press("Escape");
  assert.equal((await get(p, "notices")).unread, 2);
  await action(p, "Прочитать все");
  await p.getByText("Уведомления прочитаны").waitFor();
  assert.equal((await get(p, "notices")).unread, 0);
  await click(p, "Нужен ответ");
  await click(p, "Освободились места");
  await p.getByRole("timer").waitFor();
  await matrix(p, "offer-chromium");
  await click(p, "Отказаться от предложения");
  await p.getByRole("dialog").getByRole("button", { name: "Назад" }).click();
  assert.equal((await get(p, "waitlist")).items[0].state, "offered");
  await click(p, "Перейти к оформлению");
  await click(p, "Заполнить пример");
  await click(p, "Забронировать");
  await acceptDecision(p);
  await p.getByRole("button", { name: /^Оплатить / }).waitFor();
  await matrix(p, "checkout");
  await click(p, "Проверить отказ банка");
  await p.getByText(/Оплата не прошла/).waitFor();
  await p.reload();
  await p.getByText(/Оплата не прошла/).waitFor();
  await p.getByRole("button", { name: /^Оплатить / }).click();
  await p.locator(".stub-qr").waitFor();
  // Add a phone booking so cash reconciliation covers both sources on this trip.
  const csrf = (await manager.context().cookies(base)).find(
    (c) => c.name === "mr_csrf",
  ).value;
  const phone = await manager.request.post(
    base + "/api/v1/trips/" + ride.id + "/phone-orders",
    {
      data: {
        a: 0,
        b: 1,
        items: [{ seat: 8 }],
        name: "Тест",
        phone: "70000000000",
      },
      headers: { "X-CSRFToken": csrf, "Idempotency-Key": crypto.randomUUID() },
    },
  );
  assert(phone.ok());
  assert.equal((await get(p, "notices?filter=reply")).items.length, 0);
  const booking = await get(p, "orders/" + offered.offer.id);
  assert.equal(booking.status, "confirmed");
  assert.equal(booking.total, 145000);
  await click(p, "Вернуть билет");
  const choice = p.getByRole("checkbox", { name: /Место №/ });
  await choice.focus();
  await p.keyboard.press("Space");
  await p.getByText(/К возврату ·/).waitFor();
  await matrix(p, "refund");
  await p.keyboard.press("Space");
  await click(p, "Вернуть билет");
  await p.locator(".stub-qr").click();
  const buffer = await p.locator(".large-qr svg").screenshot();
  await p.keyboard.press("Escape");
  const driver = await login(1, "/app/driver/" + ride.id);
  await driver.evaluate(() => navigator.serviceWorker.ready);
  await driver.getByLabel("Сканировать билет").click();
  await driver
    .getByLabel("Фото билета")
    .setInputFiles({ name: "demo.png", mimeType: "image/png", buffer });
  await driver.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(
    await driver.getByLabel(/Номер места,/).inputValue(),
    booking.people[0].code,
  );
  await driver.context().setOffline(true);
  await action(driver, "На посадке");
  await action(driver, "Сел");
  await driver.getByLabel(/Номер места,/).fill("");
  await action(driver, "Сел");
  await click(driver, "Принять оплату");
  await click(driver, "Карта");
  await shot(driver, "pay");
  await acceptDecision(driver);
  await driver
    .getByText(/Не отправлено 4/)
    .first()
    .waitFor();
  let lost = false;
  await driver.route("**/api/v1/sync", async (route) => {
    if (!lost && route.request().postDataJSON().kind === "paid") {
      assert((await route.fetch()).ok());
      lost = true;
      return route.abort("connectionreset");
    }
    return route.continue();
  });
  await driver.context().setOffline(false);
  await driver
    .getByRole("button", { name: /Очередь пуста/ })
    .waitFor({ timeout: 24000 });
  assert(lost);
  const manifest = await get(manager, "trips/" + ride.id + "/manifest");
  assert.equal(manifest.people.length, 2);
  assert(manifest.people.some((p) => p.board && p.online));
  assert(manifest.people.some((p) => p.board && p.method === "Карта"));
  console.log("Scan, offline payment, lost response, replay OK");
  for (const label of [
    "Закрыть посадку",
    "Выехал",
    "Прибыл",
    "Вышел",
    "Вышел",
    "Закрыть посадку",
    "Завершить рейс",
  ])
    await action(driver, label);
  await driver
    .getByText(/Завершён ·/)
    .first()
    .waitFor();
  await driver.getByRole("button", { name: /Очередь пуста/ }).waitFor();
  const owner = await page(b);
  await owner.goto(base + "/app/finance?carrier=" + ride.company);
  await signIn(owner, 4);
  await owner.getByLabel("Текущий пароль").fill(fixture(4).password);
  await owner.getByLabel("Новый PIN").fill("8237");
  await owner.getByLabel("Повторите PIN").fill("8237");
  await action(owner, "Сменить PIN");
  await click(owner, "Вывести деньги");
  await owner.getByLabel("Сумма, ₽").fill("1000");
  await matrix(owner, "wallet");
  await owner.addStyleTag({ content: "html {font-size: 150%}" });
  await shot(owner, "wallet-large");
  await owner.getByLabel("Рабочий PIN", { exact: true }).fill("8237");
  const before = await get(owner, "finance?carrier=" + ride.company);
  assert(before.owner && before.balance.available >= 145000);
  await owner.getByRole("button", { name: /^Вывести 1/ }).click();
  await acceptDecision(owner);
  await owner.getByText("Заявка на вывод принята").waitFor();
  await owner
    .locator("section")
    .filter({ hasText: "Тестовая карта" })
    .first()
    .waitFor();
  for (let n = 0; n < 40; n++) {
    const result = await get(owner, "finance?carrier=" + ride.company);
    if (result.balance.paidOut === before.balance.paidOut + 100000) break;
    await owner.waitForTimeout(250);
  }
  const after = await get(owner, "finance?carrier=" + ride.company);
  assert.equal(after.balance.paidOut, before.balance.paidOut + 100000);
  assert.equal(after.balance.available, before.balance.available - 100000);
  console.log("Wallet, PIN and automatic withdrawal OK");
  const shifts = "/app/shifts?carrier=" + ride.company;
  await driver.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("cash:") || key.startsWith("settlement:"))
        throw new DOMException("Full", "QuotaExceededError");
      return write.call(this, key, value);
    };
  });
  await driver.goto(base + shifts);
  await driver.getByText(/Не удалось сохранить копию смены/).waitFor();
  await driver
    .locator(".feed-item")
    .filter({ hasText: "Рейсы № " + ride.id })
    .first()
    .click();
  await driver.getByLabel(/Факт.*Наличные/).fill("0");
  await driver.getByLabel(/Факт.*Карта/).fill("1350");
  await driver.getByText(/Суммы доступны только/).waitFor();
  await driver
    .getByText(/Недостача/)
    .first()
    .waitFor();
  await driver.getByLabel("Что нужно сверить").fill("Проверить терминал");
  await shot(driver, "shortage");
  await action(driver, "Передать диспетчеру");
  await driver.getByText("Передано на сверку").waitFor();
  await click(manager, "Разделы");
  await manager.getByRole("button", { name: "Смены", exact: true }).click();
  await manager
    .locator(".feed-item")
    .filter({ hasText: "Рейсы № " + ride.id })
    .first()
    .click();
  await manager.getByLabel(/Факт.*Карта/).fill("1450");
  await manager
    .getByLabel("Итог проверки и ответственный")
    .fill("Сверено по отчёту терминала");
  await action(manager, "Завершить сверку");
  await manager.getByText(/При закрытии/).waitFor();
  const reports = (await get(manager, "shifts?carrier=" + ride.company)).items;
  const result = reports.find((s) =>
    s.current.trips.some((t) => t.id === ride.id),
  );
  assert.equal(result.report.current.net, 145000);
  assert.equal(
    result.report.current.trips.flatMap((t) => t.lines.flatMap((l) => l.moves))
      .length,
    1,
  );
  assert.equal(result.report.previous.delta["Карта"], -10000);
  assert.equal(result.status, "closed");
  console.log(
    "Dispatcher verified one payment, shortage history and final report",
  );
  for (const engine of [chromium, webkit, firefox]) {
    const browser = await engine.launch();
    try {
      for (const [who, where, title, name] of [
        [p, "/app/notices", "Бронь подтверждена", "feed"],
        [p, "/app/waitlist/" + mine.id, "К заказу", "request"],
        [driver, shifts, "При закрытии", "shift"],
      ]) {
        const view = await page(browser, await who.context().storageState());
        await view.goto(base + where);
        if (name === "shift")
          await view
            .locator(".feed-item")
            .filter({ hasText: "Рейсы № " + ride.id })
            .first()
            .click();
        await view.getByText(title, { exact: false }).first().waitFor();
        await matrix(view, name + "-" + engine.name());
        if (name === "feed") {
          await view.setViewportSize({ width: 720, height: 650 });
          await view.addStyleTag({ content: "html {zoom:2}" });
          await shot(view, "zoom-" + engine.name());
        }
        await view.context().close();
      }
    } finally {
      await browser.close();
    }
  }
  assert.deepEqual(errors, []);
  console.log("New screens, seven widths OK");
} catch (e) {
  console.error(errors);

  throw e;
} finally {
  await b.close();
}
