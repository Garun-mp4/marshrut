import { signIn } from "./login.mjs";
import { acceptDecision } from "./decide.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import sharp from "sharp";
const b = await chromium.launch();
const base = process.env.MR_BASE;
assert(
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base) &&
    !base.endsWith(":5173"),
);
mkdirSync("../docs/screens", { recursive: true });
const shot = async (p, id) => {
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  const image = await p.screenshot({ fullPage: true });
  await sharp(image)
    .resize({
      width: Math.min(1440, p.viewportSize().width),
      withoutEnlargement: true,
    })
    .webp({ quality: 90 })
    .toFile("../docs/screens/" + id + ".webp");
  await sharp(image)
    .resize({ width: Math.min(920, p.viewportSize().width) })
    .png()
    .toFile("../.local/" + id + ".png");
};
let last;
function observe(p) {
  last = p;
  p.on("pageerror", (err) => console.error(err.message));
  p.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url().split("?")[0]);
  });
  p.setDefaultTimeout(6000);
  return p;
}
async function page(path, w = 390) {
  const ctx = await b.newContext({
    viewport: { width: w, height: 844 },
    deviceScaleFactor: w < 500 ? 2 : 1,
    isMobile: w < 500,
    hasTouch: w < 500,
  });
  const p = observe(await ctx.newPage());
  await p.goto(base + path);
  return p;
}
const click = (p, t) => p.getByText(t, { exact: true }).first().click();
async function login(p, i) {
  await signIn(p, i);
}
try {
  let p = await page(process.argv.includes("landing") ? "/" : "/app");
  if (process.argv.includes("landing"))
    await p.locator(".hero-action").getByText("Найти рейс").click();
  const offset = Number(process.env.MR_E2E_OFFSET || 1);
  const date = new Date(Date.now() + 4 * 3600000 + offset * 86400000)
    .toISOString()
    .slice(0, 10);
  if (offset === 1) await click(p, "Завтра");
  else await p.getByLabel("Дата отправления").fill(date);
  await p.locator(".result").first().waitFor();
  await shot(p, "search");
  await click(p, "О рейсе");
  await click(p, "Выбрать место");
  await p.getByRole("button", { name: /Место 7,/ }).click();
  await p.getByRole("button", { name: "Багаж", exact: true }).click();
  await p
    .getByRole("button", { name: "Добавить чемодан · место 7", exact: true })
    .click();
  await p.getByRole("button", { name: "Готово", exact: true }).click();
  await p.mouse.move(0, 0);
  const tripId = new URL(p.url()).pathname.split("/").at(-1);
  await shot(p, "cabin");
  await click(p, "Продолжить");
  const form = p.locator(".booking-login");
  await form.waitFor();
  assert.equal(await form.locator("select").count(), 0);
  assert.equal(await form.locator("input").count(), 2);
  await signIn(p, 0);
  await click(p, "Забронировать");
  await p.getByText("Укажите фамилию и имя").waitFor();
  assert(
    await p
      .getByLabel(/Фамилия/)
      .evaluate((el) => el === document.activeElement),
  );
  const birth = p.getByLabel("Дата рождения");
  await birth.pressSequentially("29022000");
  assert.equal(await birth.inputValue(), "29.02.2000");
  await click(p, "Заполнить пример");
  await p.getByRole("radio", { name: "Другой пассажир" }).check();
  assert.equal(await p.getByLabel(/Фамилия/).inputValue(), "");
  await p.getByRole("radio", { name: "Я", exact: true }).check();
  assert.equal(await p.getByLabel(/Фамилия/).inputValue(), "Руслан Примеров");
  await p
    .locator(".checkout-summary")
    .getByText(/Руслан Примеров/)
    .waitFor();
  const released = p.waitForResponse(
    (r) => r.url().endsWith("/cancel") && r.ok(),
  );
  await click(p, "Назад");
  await released;
  assert.equal(await p.locator(".chair.selected").innerText(), "7");
  await p
    .locator(".dock-bags")
    .filter({ hasText: /Багаж · 1/ })
    .waitFor();
  await click(p, "Продолжить");
  assert.equal(await p.getByLabel(/Фамилия/).inputValue(), "Руслан Примеров");
  await p
    .locator(".checkout-summary")
    .getByText(/Руслан Примеров/)
    .first()
    .waitFor();
  const booked = p.waitForResponse(
    (r) =>
      r.url().endsWith("/orders") && r.request().method() === "POST" && r.ok(),
  );
  await click(p, "Забронировать");
  const reviewSheet = p.getByRole("dialog", { name: "Всё верно?" });
  await reviewSheet.getByText("Руслан Примеров").waitFor();
  await reviewSheet.getByText(/DEMO-000/).waitFor();
  assert(!(await reviewSheet.locator(".decision-accept").isDisabled()));
  await reviewSheet.getByText("К правкам").click();
  assert.equal(await p.getByLabel(/Фамилия/).inputValue(), "Руслан Примеров");
  await click(p, "Забронировать");
  await acceptDecision(p, "Перейти к оплате");
  await p.getByRole("button", { name: /^Оплатить / }).click();
  const unpaid = await (await booked).json();
  assert.equal(unpaid.status, "hold");
  assert.equal(unpaid.code, "");
  const ticketPath = "/app/orders/" + unpaid.id;
  await p.getByText("Бронь подтверждена", { exact: true }).waitFor();
  const confirmation = await (
    await p.request.get(base + "/api/v1/orders/" + unpaid.id)
  ).json();
  assert(confirmation.checkout.paid);
  assert.equal(new URL(p.url()).pathname, ticketPath);
  await p.getByRole("heading", { name: "Мои поездки" }).waitFor();
  assert.equal(
    await p.locator('.appbar nav a[aria-current="page"]').textContent(),
    "Мои поездки",
  );
  await p.locator(".appbar .account").click();
  const current = p.locator(".current-trip");
  assert.equal(await current.getAttribute("href"), ticketPath);
  await current.click();
  await p.getByText("Бронь подтверждена", { exact: true }).waitFor();
  assert.equal(new URL(p.url()).pathname, ticketPath);
  assert.equal(
    await p.locator(".code strong").textContent(),
    confirmation.code,
  );
  const code = await p.locator(".inset .row b").first().innerText();
  await p.locator(".ticket-tools h1 a").click();
  const nextTrip = p.locator(".journey.featured");
  assert.equal(await nextTrip.getAttribute("href"), ticketPath);
  await nextTrip.click();
  await p.getByText("Бронь подтверждена", { exact: true }).waitFor();
  const [pdf] = await Promise.all([
    p.waitForEvent("download"),
    p.getByRole("button", { name: "Скачать PDF" }).click(),
  ]);
  assert.equal(
    pdf.suggestedFilename(),
    "MARSHRUT-" + confirmation.code + ".pdf",
  );
  assert.equal(await pdf.failure(), null);
  await shot(p, "ticket");
  console.log("order OK");
  if (process.argv.includes("landing")) {
    await p.locator(".appbar .brand").click();
    await p.getByRole("button", { name: "Меню", exact: true }).click();
    await p.locator(".appbar nav").getByText("Мои поездки").click();
    await p.locator(`.journey[href="${ticketPath}"]`).click();
    assert.equal(
      await p.locator(".code strong").textContent(),
      confirmation.code,
    );

    const returning = await page("/#ticket");
    await returning.locator("#ticket a").click();
    await login(returning, 0);
    await returning.locator(`.journey[href="${ticketPath}"]`).click();
    await returning.getByText(code, { exact: true }).waitFor();
    await returning.locator(".appbar .brand").click();
    await returning.locator('#crew a[href="/app/driver"]').click();
    await returning.getByText("Стать водителем", { exact: true }).waitFor();
    await returning.context().close();
  }
  const driver = await page("/app/driver/" + tripId);
  await login(driver, 2);
  await driver.getByText(code, { exact: false }).first().waitFor();
  if (process.argv.includes("landing")) {
    await driver.locator(".appbar .brand").click();
    await driver.locator('#crew a[href="/app/driver"]').click();
    await driver.locator(".work-tabs").getByText("Рейсы").click();
    await driver.getByRole("heading", { name: "Мои рейсы" }).waitFor();
    await driver.locator(`.duty[href="/app/driver/${tripId}"]`).click();
    await driver.getByText(code, { exact: false }).first().waitFor();
  }
  await shot(driver, "driver");
  await driver
    .locator(".person")
    .filter({ hasText: code })
    .first()
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot(driver, "driver-passenger");
  const disp = await page("/app/company/1", 1440);
  await login(disp, 3);
  await disp.getByLabel("Календарь").fill(date);
  await disp.getByText(code, { exact: false }).first().waitFor();
  await shot(disp, "dispatch");
  console.log("same code OK");
  const panels = {};
  for (const [role, path, width, title] of [
    [4, "company/1", 820, "Автопарк"],
    [5, "admin", 1280, "Перевозчики"],
  ]) {
    const q = await page("/app/" + path, width);
    await login(q, role);
    if (role === 4 && process.argv.includes("landing")) {
      await q.getByText(title, { exact: true }).first().waitFor();
      await q.locator(".appbar .brand").click();
      await q.locator('#crew a[href="/app/business"]').click();
      await q.getByRole("heading", { name: "Подключить компанию" }).waitFor();
      await q.locator('main a[href="/app/company/1"]').click();
    }
    panels[role] = q;
    await click(q, title);
    await shot(q, role === 4 ? "fleet" : "admin");
  }
  last = driver;

  await driver.evaluate(() => navigator.serviceWorker.ready);
  const ctx = driver.context(),
    address = driver.url();
  await ctx.setOffline(true);
  await driver.close();
  const reopen = async () => {
    const p = observe(await ctx.newPage());
    await p.goto(address);
    return p;
  };
  let offline = await reopen();
  await click(offline, "На посадке");
  await acceptDecision(offline);
  await offline.getByText("Закрыть посадку").waitFor();
  const person = (p) => p.locator(".person").filter({ hasText: code }).first();
  await person(offline).getByText("Сел", { exact: true }).click();
  await acceptDecision(offline);
  await offline
    .getByText(/Не отправлено 2/)
    .first()
    .waitFor();
  assert.equal(await person(offline).getByText("Принять оплату").count(), 0);
  await offline.close();
  offline = await reopen();
  await offline
    .getByText(/Не отправлено 2/)
    .first()
    .waitFor();
  await shot(offline, "offline");
  // Deliver the boarding mark to Django, then lose the HTTP response and retry.
  // Let the session refresh arrive while a driver decision is open.
  let resumeSession;
  const session = new Promise((resolve) => {
    resumeSession = resolve;
  });
  await ctx.route("**/api/v1/me", async (route) => {
    await session;
    await route.continue();
  });
  let lost = false;
  await ctx.route("**/api/v1/sync", async (route) => {
    if (!lost && route.request().postDataJSON().kind === "board") {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      lost = true;
      return route.abort("connectionreset");
    }
    await route.continue();
  });
  const loss = offline.waitForEvent(
    "requestfailed",
    (req) => req.url().endsWith("/sync") && req.postDataJSON().kind === "board",
  );
  await ctx.setOffline(false);
  await loss;
  assert(lost);
  await offline
    .getByRole("button", { name: "Синхронизировать", exact: true })
    .click();
  offline.setDefaultTimeout(12500);
  await offline
    .getByRole("button", { name: /Очередь пуста/ })
    .first()
    .waitFor();
  await person(offline)
    .getByText(/Оплачено онлайн/)
    .waitFor();
  const receipt = await (
    await disp.request.get(base + "/api/v1/trips/" + tripId + "/manifest")
  ).json();
  assert.equal(
    receipt.people.filter(
      (x) => x.code === code && x.board && x.paid && x.fare === 160000,
    ).length,
    1,
  );
  console.log("offline OK, boarding answer lost then replayed");
  const order = await (
    await p.request.get(
      base + "/api/v1/orders/" + new URL(p.url()).pathname.split("/").at(-1),
    )
  ).json();
  assert.equal(order.trip.id, Number(tripId));
  assert.equal(order.people[0].code, code);
  assert.equal(order.total, 160000);
  await click(offline, "Закрыть посадку");
  await offline.locator(".decision-accept").waitFor();
  resumeSession();
  await offline
    .locator('a[href="/app/driver/cab/profile"], a[href="/app/profile"]')
    .filter({ hasText: "Артём" })
    .first()
    .waitFor({ state: "attached" });
  await acceptDecision(offline);
  for (let i = 0; i < receipt.people.length - 1; i++) {
    await click(offline, "Неявка");
    await acceptDecision(offline);
  }
  await click(offline, "Выехал");
  await acceptDecision(offline);
  await click(offline, "Прибыл");
  await acceptDecision(offline);
  await person(offline).getByText("Вышел", { exact: true }).click();
  await acceptDecision(offline);
  await person(offline).getByText("Багаж выдан", { exact: true }).click();
  await acceptDecision(offline);
  await click(offline, "Закрыть посадку");
  await acceptDecision(offline);
  await click(offline, "Завершить рейс");
  await acceptDecision(offline);
  await offline
    .getByText(/Завершён ·/)
    .first()
    .waitFor();
  await p.reload();
  await p.getByLabel("Уехали на своём месте?").selectOption("same");
  await acceptDecision(p);
  await p
    .getByText("Уехали на своём месте?", { exact: false })
    .waitFor({ state: "detached" });
  await p.getByLabel("Общая оценка").selectOption("5");
  await p
    .getByLabel("Отзыв", { exact: true })
    .fill("Тестовая поездка с багажом");
  await click(p, "Отправить отзыв");
  await acceptDecision(p);
  await p.getByText("Спасибо за отзыв").waitFor();
  await p.locator(".ticket-tools h1 a").click();
  await p.getByRole("link", { name: /^История/ }).click();
  await p
    .locator('.past-trip[href="' + ticketPath + '"]')
    .getByText("Завершена")
    .click();
  await p.locator(".ticket-tools h1 a").click();
  await p
    .locator('.order-sections [aria-current="page"]')
    .filter({ hasText: "История" })
    .waitFor();
  const owner = panels[4],
    admin = panels[5];
  await click(owner, "Отзывы");
  owner.setDefaultTimeout(12000);
  const review = owner
    .locator(".ad-record")
    .filter({ hasText: "Тестовая поездка с багажом" })
    .first();
  await review.getByRole("button", { name: "Ответить" }).click();
  await owner.locator(".decision-body textarea").fill("Спасибо за поездку");
  await acceptDecision(owner);
  await review.getByText("Спасибо за поездку").waitFor();
  await click(admin, "Отзывы");
  admin.setDefaultTimeout(12000);
  const moderation = admin
    .locator(".ad-record")
    .filter({ hasText: "Спасибо за поездку" })
    .first();
  await moderation.getByRole("button", { name: "Опубликовать" }).click();
  await admin.locator(".decision-body textarea").fill("Проверено");
  await acceptDecision(admin);
  await moderation.getByText(/Одобрен/).waitFor();
  const stats = (
    await (await owner.request.get(base + "/api/v1/company?id=1")).json()
  ).stats;
  assert.equal(stats.boarded, 0);
  assert.equal(stats.reviews.length, 0);
  console.log("journey ended, owner reply and moderation, demo excluded");
  last = p;
  await p.goto(base + "/app");
  await p.getByLabel("Дата отправления").fill(date);
  await p.getByRole("combobox", { name: "Пассажиры" }).selectOption("2");
  await p.waitForFunction(() =>
    document.querySelector(".result a")?.href.includes("count=2"),
  );
  await click(p, "О рейсе");
  await click(p, "Выбрать места");
  await click(p, "Выбрать рядом");
  await click(p, "Продолжить");
  await p.getByText("Заполнить пример").first().click();
  await p.getByRole("button", { name: /^Далее · место/ }).click();
  await p.getByText("Заполнить пример").last().click();
  await click(p, "Забронировать");
  await p.getByText("Подтвердите право оформить билет").waitFor();
  await p.getByText("Я получил разрешение", { exact: false }).click();
  await p
    .locator(".checkout-summary")
    .getByText(/Руслан Примеров/)
    .first()
    .waitFor();
  await click(p, "Забронировать");
  await acceptDecision(p, "Перейти к оплате");
  await p.getByRole("button", { name: /^Оплатить / }).click();
  await p.getByText("Бронь подтверждена", { exact: true }).waitFor();

  await p.getByText("Вернуть билет", { exact: true }).click();
  await p
    .getByRole("checkbox", { name: /Место №/ })
    .last()
    .check();
  await p
    .getByRole("dialog")
    .getByRole("button", { name: /^Вернуть / })
    .click();
  await acceptDecision(p);
  await p.getByText(/Возвращено ·/).waitFor();
  await p.getByText("Отменено", { exact: true }).first().waitFor();
  await p.locator(".refund-open").click();
  await p.getByRole("dialog").locator(".refund-single").waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("dialog").waitFor({ state: "detached" });
  console.log("group partial cancellation OK");
} catch (err) {
  console.error(err.message);
  if (last && !last.isClosed())
    console.log((await last.locator("body").innerText()).slice(-900));
  process.exitCode = 1;
} finally {
  await b.close();
}
