import { acceptDecision } from "./decide.mjs";
// Run against a disposable, freshly seeded database only.
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
const busFile = {
  name: "bus.webp",
  mimeType: "image/webp",
  buffer: readFileSync("public/media/bus480.webp"),
};
const port = Number(process.env.MR_TEST_API);
assert(
  port > 8000 && port !== 8000,
  "Specify a disposable server in MR_TEST_API",
);
const server = await preview({
  configFile: false,
  preview: {
    port: 5193,
    strictPort: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:" + port, changeOrigin: false },
    },
  },
});
const root = "http://localhost:5193/app/driver";
const b = await (process.argv.includes("webkit") ? webkit : chromium).launch();
const p = await b.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
});
p.on("pageerror", (err) => console.error(err));
p.setDefaultTimeout(12000);
const click = (t) => p.getByText(t, { exact: true }).first().click();
const shot = async (label) => {
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    label,
  );
  await p.screenshot({ path: "../.local/work/" + label + ".png" });
};
mkdirSync("../.local/work", { recursive: true });
try {
  await p.goto(root);
  await p.getByLabel("Выбрать демоаккаунт").selectOption("+70000000002");
  await click("Получить код");
  const code = (await p.getByText(/Код в симуляторе/).innerText()).slice(-6);
  await p.getByLabel("Код из СМС").fill(code);
  await p.getByLabel(/PIN/).fill("2718");
  await p.locator("form button").first().click();
  await p.locator(".work-tabs").waitFor();
  await shot("home");
  await p.goto(root + "/cab/setup");
  await p.getByLabel(/Имя и фамилия/).fill("");
  assert(await p.getByText("Далее", { exact: true }).isDisabled());
  await p.getByLabel(/Имя и фамилия/).fill("Артём Примеров");
  await p.getByRole("slider").press("Home");
  for (let i = 0; i < 12; i++) await p.getByRole("slider").press("ArrowRight");
  await p.getByText("12 лет", { exact: true }).waitFor();
  await shot("setup");
  await p.locator("input[type=file]").setInputFiles(busFile);
  await p.locator(".cropper[open]").waitFor();
  await click("Повернуть");
  await click("Сбросить");
  await p.getByLabel("Масштаб фото").fill("1.5");
  await p.locator("canvas").press("ArrowLeft");
  await shot("crop");
  await click("Готово");
  await p.locator(".photo-orb img").waitFor();

  await click("Далее");
  await p.getByLabel("Имя в Telegram").fill("https://t.me/demo_test");
  await p.getByRole("switch", { name: "Telegram" }).check();
  await shot("contacts");
  await p.getByRole("switch", { name: "Telegram" }).uncheck();
  await p.reload();
  assert.equal(await p.getByLabel("Имя в Telegram").inputValue(), "demo_test");
  await click("Далее");
  await p.locator(".work-next").getByText("Назад").click();
  assert.equal(await p.getByLabel("Имя в Telegram").inputValue(), "demo_test");
  await click("Далее");
  await p.getByRole("switch", { name: "Отмена брони" }).uncheck();
  await shot("notifications");
  await click("Далее");
  await p.locator(".portrait-view img").waitFor();
  await shot("preview");
  await click("Завершить");
  await acceptDecision(p);
  await p.locator("h2").filter({ hasText: "Автопарк" }).waitFor();
  await shot("saved-profile");
  await click("Настройки");
  await shot("profile");
  await click("Публичный профиль");
  await p.getByText("Артём Примеров", { exact: true }).waitFor();
  await click("Машины");
  await click("Добавить автобус");
  await shot("catalog");
  await p.getByText("Crafter длинная база", { exact: false }).first().click();
  await p.getByLabel("Госномер").fill("К111ТТ");
  await p.getByLabel("USB").check();
  await p.locator("input[type=file]").setInputFiles(busFile);
  await p.locator(".work-photo").waitFor();
  await click("Далее");
  await p.locator(".builder").scrollIntoViewIfNeeded();
  await p
    .locator(".builder")
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot("editor");
  await p.getByLabel("Место 7, ряд 3", { exact: true }).click();
  await shot("seat");
  await click("Оставить только перевозчику");
  await p.reload();
  await click("Продолжить настройку");
  await click("Добавить ряд");
  await click("1 + 1");
  assert.equal(await p.locator(".builder .chair:not(.empty-cell)").count(), 18);
  await click("Отменить");
  await click("Вид пассажира");
  assert.equal(await p.locator(".builder .chair.offline").count(), 1);
  await click("Далее");
  await click("Далее");
  await p.getByLabel(/Максимум мест/).selectOption("3");
  await click("Далее");
  await click("Наличные");
  await click("Далее");
  await click("Сохранить версию");
  await acceptDecision(p);
  await p.getByText(/Назначить на выезд/).click();
  await shot("schedule");
  await click("К тарифам");
  await click("К датам");
  const date = new Date(
    Date.now() +
      4 * 3600000 +
      (Number(process.env.DAY_OFFSET) || 11) * 86400000,
  )
    .toISOString()
    .slice(0, 10);
  await p.getByLabel("Дата", { exact: true }).fill(date);
  await click("Опубликовать в демо");
  await acceptDecision(p);
  await p.getByText("Сохранено в учебном расписании").waitFor();
  const items = (
    await (
      await p.request.get("http://localhost:5193/api/v1/trips?date=" + date)
    ).json()
  ).items;
  const item = items.find((t) => t.bus.name.includes("К111ТТ"));
  assert.equal(item.payment, "Наличные");
  assert.equal(item.taken["7"], "offline");
  assert.equal(item.bus.limit, 3);
  const card = await (
    await p.request.get(
      "http://localhost:5193/api/v1/driver-card?trip=" + item.id,
    )
  ).json();
  assert(
    card.avatar &&
      card.vehiclePhoto &&
      !card.telegram &&
      card.name === "Артём Примеров",
  );
  for (const width of [320, 820, 1440]) {
    await p.setViewportSize({ width, height: 800 });
    for (const key of [
      "profile",
      "security",
      "alerts",
      "garage",
      "schedule",
      "ratings",
      "booking",
      "payment",
      "routes",
      "fares",
      "contacts",
      "seats",
    ]) {
      await p.goto(root + "/cab/" + key);
      await p.locator(".work-tabs").waitFor();
      await shot(key + width);
    }
  }
  await p.setViewportSize({ width: 320, height: 780 });
  await p.goto(root + "/cab/garage");
  await p.getByText("Добавить автобус").click();
  await p.getByLabel("Марка").selectOption("Mercedes-Benz");

  await p.getByText("Sprinter длинный", { exact: false }).first().click();
  if (await p.locator(".decision-accept").isVisible())
    await acceptDecision(p, "Заменить");
  await p.getByLabel("Госномер").fill("К222ТТ");
  await click("Далее");
  await p.getByLabel("Место 1, ряд 1", { exact: true }).click();
  await click("2 + 2");
  await shot("sprinter");
  assert(
    await p
      .locator(".work .row .plain")
      .evaluateAll((nodes) =>
        nodes.every((el) => el.offsetWidth >= el.scrollWidth - 1),
      ),
  );
  await p.goto(root + "/cab/security");
  await p.getByLabel("Текущий PIN").fill("2718");
  await p.getByLabel(/Новый PIN/).fill("3624");
  await p.getByLabel(/Повторите PIN/).fill("3624");
  await click("Сменить PIN");
  await acceptDecision(p, "Сменить PIN");
  await p.getByText("PIN изменён").waitFor();
  await p.getByLabel("Текущий PIN").fill("3624");
  await p.getByLabel(/Новый PIN/).fill("2718");
  await p.getByLabel(/Повторите PIN/).fill("2718");
  await click("Сменить PIN");
  await acceptDecision(p, "Сменить PIN");
  await p.getByText("PIN изменён").waitFor();
  console.log("workspace OK");
} catch (e) {
  console.error(
    (
      await p
        .locator("body")
        .innerText()
        .catch(() => "Страница недоступна")
    ).slice(-800),
  );
  throw e;
} finally {
  await b.close();
  server.httpServer.close();
  server.httpServer.closeAllConnections();
}
