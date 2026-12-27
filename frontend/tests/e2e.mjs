import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import sharp from "sharp";
const b = await chromium.launch();
const base = "http://localhost:5173";
mkdirSync("../docs/screens", { recursive: true });
const shot = async (p, id, height = 0) => {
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
  if (height)
    await sharp(image)
      .extract({ left: 0, top: 0, width: 390 * 2, height: height * 2 })
      .webp({ quality: 95 })
      .toFile("public/media/" + id + ".webp");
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
  await p.getByLabel("Выбрать демоаккаунт").selectOption("+7000000000" + i);
  await click(p, "Получить код");
  const code = (await p.getByText(/Код в симуляторе/).innerText()).slice(-6);
  await p.getByLabel("Код из СМС").fill(code);
  if (i) await p.getByLabel(/PIN/).fill("2718");
  await p.locator("form button").first().click();
}
try {
  let p = await page(process.argv.includes("landing") ? "/" : "/app");
  if (process.argv.includes("landing"))
    await p.locator(".localnav").getByText("Найти рейс").click();
  await click(p, "Завтра");
  await p.locator(".result").first().waitFor();
  await shot(p, "search");
  await click(p, "Выбрать места");
  await p.getByRole("button", { name: /Место 7,/ }).click();
  await p.getByRole("combobox", { name: "Чемодан" }).selectOption("1");
  await p.mouse.move(0, 0);
  await shot(p, "cabin", 844);
  await click(p, "Продолжить");
  await login(p, 0);
  await click(p, "Начать оформление");
  await click(p, "Заполнить пример");
  await click(p, "Проверить заказ");
  await click(p, "Назад");
  assert.equal(await p.getByLabel(/Фамилия/).inputValue(), "Руслан Примеров");
  await click(p, "Проверить заказ");
  await click(p, "Забронировать");
  await p.getByText("Бронь подтверждена").waitFor();
  const code = await p.locator(".inset .row b").first().innerText();
  await shot(p, "ticket", 844);
  console.log("order OK");
  const driver = await page("/app/driver/4");
  await login(driver, 2);
  await driver.getByText(code, { exact: false }).first().waitFor();
  await shot(driver, "driver");
  await driver
    .locator(".person")
    .filter({ hasText: code })
    .first()
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await sharp(await driver.screenshot())
    .webp({ quality: 95 })
    .toFile("public/media/driver.webp");
  const disp = await page("/app/company/1", 1440);
  await login(disp, 3);
  const day = await disp.getByLabel("Календарь").inputValue();
  await disp
    .getByLabel("Календарь")
    .fill(new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10));
  await disp.getByText(code, { exact: false }).first().waitFor();
  await shot(disp, "dispatch");
  console.log("same code OK");
  for (const [role, path, width, title] of [
    [4, "company/1", 820, "Автопарк"],
    [5, "admin", 1280, "Перевозчики"],
  ]) {
    const q = await page("/app/" + path, width);
    await login(q, role);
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
  await offline.getByText("Закрыть посадку").waitFor();
  const person = (p) => p.locator(".person").filter({ hasText: code }).first();
  await person(offline).getByText("Сел", { exact: true }).click();
  await offline
    .getByText(/Не отправлено 2/)
    .first()
    .waitFor();
  await person(offline).getByText("Принять оплату", { exact: true }).click();
  await offline
    .getByText(/Не отправлено 3/)
    .first()
    .waitFor();
  await offline.close();
  offline = await reopen();
  await offline
    .getByText(/Не отправлено 3/)
    .first()
    .waitFor();
  await shot(offline, "offline");
  await ctx.setOffline(false);
  await offline
    .getByText(/Очередь пуста/)
    .first()
    .waitFor();
  await person(offline)
    .getByText(/✓ Оплачено/)
    .waitFor();
  console.log("offline OK");
  last = p;
  await p.goto(base + "/app");
  await click(p, "Завтра");
  await p.getByRole("combobox", { name: "Пассажиры" }).selectOption("2");
  await p.waitForFunction(() =>
    document.querySelector(".result a")?.href.includes("count=2"),
  );
  await click(p, "Выбрать места");
  await click(p, "Выбрать рядом");
  await click(p, "Удержать на 5 минут");
  await p.getByText("Заполнить пример").first().click();
  await p.getByText("Заполнить пример").last().click();
  await p.getByText("Я получил разрешение", { exact: false }).click();
  await click(p, "Проверить заказ");
  await click(p, "Забронировать");
  await p.getByText("Бронь подтверждена").waitFor();
  p.once("dialog", (d) => d.accept());
  await p.getByText("Отменить", { exact: true }).last().click();
  await p.getByText("Отменено", { exact: true }).first().waitFor();
  assert.equal(await p.getByText("Отменить", { exact: true }).count(), 1);
  console.log("group partial cancellation OK");
} catch (err) {
  console.error(err.message);
  if (last && !last.isClosed())
    console.log((await last.locator("body").innerText()).slice(-900));
  process.exitCode = 1;
} finally {
  await b.close();
}
