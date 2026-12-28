import { acceptDecision } from "./decide.mjs";
// Run after npm run build. All API responses are local fixtures.
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  configFile: false,
  preview: { port: 5194, strictPort: true },
});
const root = "http://localhost:5194/app/driver/cab/";
const me = {
  id: 3,
  name: "Артём",
  phone: "70000000002",
  roles: [{ role: "driver", carrier_id: 1, carrier__name: "Северный берег" }],
};
async function check(browser, width) {
  const p = await browser.newPage({
    viewport: { width, height: 900 },
    serviceWorkers: "block",
    hasTouch: width < 500,
    isMobile: width < 500,
  });
  p.setDefaultTimeout(5000);
  const reviews = [];
  const profile = { name: "Артём Примеров", years: 21 };
  await p.route("**/api/v1/**", (r) =>
    r.fulfill({
      json: r.request().url().endsWith("/me")
        ? me
        : {
            p: profile,
            editor: true,
            public: { ...profile, reviews },
            alerts: [],
            vehicles: [
              {
                id: 1,
                spec: {
                  name: "Комфорт · М103РТ",
                  features: "USB · Кондиционер",
                  count: 3,
                  rows: [[1, 2, -1, 3]],
                  quota: [1, 2, 3],
                  units: 10,
                  bagPrice: 10000,
                  mass: 100000,
                },
              },
            ],
            stops: ["Астрахань", "Кизляр"].map((city, id) => ({
              id: id + 1,
              detail: { city, address: "Вокзал" },
            })),
            patterns: [],
            trips: [],
          },
    }),
  );
  const shot = async (label) => {
    await p.evaluate(() => document.fonts.ready);
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      label + " " + width,
    );
    if (width === 390 || width === 320)
      await p.screenshot({
        path:
          "../.local/work/" +
          label +
          width +
          "-" +
          browser.browserType().name() +
          ".png",
        animations: "disabled",
        fullPage: true,
      });
  };
  const click = (t) => p.getByText(t, { exact: true }).first().click();
  await p.goto(root + "setup");
  const ruler = p.locator(".ruler");
  await ruler.waitFor();
  await shot("first");
  await ruler.press("Home");
  await p.getByText("Меньше года", { exact: true }).waitFor();
  await ruler.press("End");
  await p.getByText("80 лет", { exact: true }).waitFor();
  await ruler.evaluate((el) => {
    el.scrollLeft = 24 * 12;
  });
  await p.getByText("12 лет", { exact: true }).waitFor();
  if (width === 1440) {
    await p.evaluate(async () => {
      const dt = new DataTransfer();
      const blob = await (await fetch("/media/bus480.webp")).blob();
      dt.items.add(new File([blob], "bus.webp", { type: "image/webp" }));
      for (const type of ["dragover", "drop"])
        document.body.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            dataTransfer: dt,
          }),
        );
    });
    await p.locator("dialog[open]").waitFor();
    const canvas = p.locator("canvas");
    const image = () => canvas.evaluate((el) => el.toDataURL());
    const { x, y } = await canvas.boundingBox();
    const before = await image();
    await p.mouse.move(x + 110, y + 120);
    await p.mouse.down();
    await p.mouse.move(x + 190, y + 120, { steps: 10 });
    await p.mouse.up();
    await p.waitForTimeout(100);
    assert((await image()) !== before, "panning");
    await click("Отмена");
    assert.equal(await p.locator(".photo-orb img").count(), 0);
    await p.locator("input[type=file]").setInputFiles({
      name: "photo.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("invalid"),
    });
    await p.locator(".portrait > [role=alert]").waitFor();
  }
  if (width === 390 && browser.browserType() === chromium) {
    const cd = await p.context().newCDPSession(p);
    const touch = (type, touchPoints = []) =>
      cd.send("Input.dispatchTouchEvent", { type, touchPoints });
    const { x, y } = await ruler.boundingBox();
    await touch("touchStart", [{ x: x + 160, y: y + 15 }]);
    for (let i = 1; i <= 8; i++)
      await touch("touchMove", [{ x: x + 160 - i * 13, y: y + 15 }]);
    await touch("touchEnd");
    await p.waitForFunction(
      () =>
        Number(document.querySelector(".ruler").getAttribute("aria-valuenow")) >
        12,
    );
    await p.waitForTimeout(1000);
    await p
      .locator("input[type=file]")
      .setInputFiles("public/media/bus480.webp");
    await p.locator("dialog[open]").waitFor();
    const box = await p.locator("canvas").boundingBox();
    const fingers = (d) =>
      [-1, 1].map((n, id) => ({
        x: box.x + box.width / 2 + n * d,
        y: box.y + 120,
        id,
      }));
    await touch("touchStart", fingers(30));
    for (let d = 40; d <= 90; d += 10) await touch("touchMove", fingers(d));
    await touch("touchEnd");
    assert(Number(await p.getByLabel("Масштаб фото").inputValue()) > 1.5);
    await click("Отмена");
  }
  await ruler.evaluate((el) => {
    el.scrollLeft = 24 * 21;
  });
  await p.getByText("21 год", { exact: true }).waitFor();
  await click("Далее");
  await p.getByRole("switch", { name: "Telegram" }).check();
  const next = p.getByText("Далее", { exact: true });
  assert(await next.isDisabled());
  const input = p.getByLabel("Имя в Telegram");
  await input.fill("@demo_test");
  assert.equal(await input.inputValue(), "demo_test");
  assert(
    await p.locator(".tg-box>span").evaluate((el) => el.offsetHeight < 30),
  );
  await shot("second");
  await click("Далее");
  await p.getByRole("switch", { name: "Отмена брони" }).uncheck();
  await shot("third");
  await click("Далее");
  await p.locator(".empty-reviews").waitFor();
  assert.equal(
    await p.locator(".contact-actions a").getAttribute("href"),
    "https://t.me/demo_test",
  );
  await shot("fourth");
  const back = p
    .locator(".work-heading")
    .getByRole("button", { name: "Назад" });
  await back.click();
  await p.getByRole("switch", { name: "Отмена брони" }).waitFor();
  assert.equal(
    await p.getByRole("switch", { name: "Отмена брони" }).isChecked(),
    false,
  );
  await back.click();
  assert.equal(await input.inputValue(), "demo_test");
  for (const score of [5, 4, 4])
    reviews.push({
      text: "Проверка " + reviews.length,
      ratings: [0, 5, 4, 3, 5, 4],
      score,
    });
  await p.goto(root + "preview");
  await click("Оценки по категориям");
  assert.equal(await p.getByRole("meter").count(), 5);
  assert.equal(await p.locator("blockquote").count(), 2);
  await click("Все отзывы · 3");
  assert.equal(await p.locator("blockquote").count(), 3);
  assert.equal(await p.locator(".score-head strong").innerText(), "4,3");
  await shot("reviews");
  // A direct link has no in-cabinet history, so return to the profile.
  await back.click();
  await p.waitForURL(root + "profile");
  await p.locator(".work-menu").getByText("Машины", { exact: true }).click();
  const vehicle = p.getByRole("button", { name: /Комфорт · М103РТ/ });
  await vehicle.click();
  await p.getByLabel("Госномер").waitFor();
  const arrow = await back.boundingBox();
  assert(arrow.width >= 44 && arrow.height >= 44 && arrow.y >= 0);
  assert(arrow.x < (await p.locator("h1").boundingBox()).x);
  await shot("vehicle-back");
  await back.click();
  await vehicle.waitFor();
  assert.equal(await p.getByText("Продолжить настройку").count(), 0);
  await vehicle.click();
  await p.getByLabel("Госномер").fill("К222ТТ");
  await click("Далее");
  await p.locator(".builder").waitFor();
  await back.click();
  assert.equal(await p.getByLabel("Госномер").inputValue(), "К222ТТ");
  await back.click();
  await p.reload();
  await click("Продолжить настройку");
  assert.equal(await p.getByLabel("Госномер").inputValue(), "К222ТТ");
  await back.click();
  await click("Добавить автобус");
  await p.getByLabel("Поиск модели").waitFor();
  await back.click();
  await vehicle.waitFor();
  await back.click();
  await p.waitForURL(root + "profile");
  await p
    .locator(".work-menu")
    .getByText("Бронирование", { exact: true })
    .click();
  await vehicle.waitFor();
  await shot("booking");
  for (const accept of [false, true]) {
    await vehicle.click();
    await p
      .getByRole("dialog")
      .getByText(/заменит черновик/)
      .waitFor();
    if (accept) await acceptDecision(p, "Открыть");
    else await click("Остаться");
    if (!accept) await vehicle.waitFor();
  }
  await click("Изменить резерв");
  await p.locator(".builder").waitFor();
  await back.click();
  await p.getByLabel("Максимум мест в онлайн-заказе").waitFor();
  await back.click();
  await vehicle.waitFor();
  await p.locator(".work-tabs").getByText("График").click();
  await p.locator(".plan-month").waitFor();
  await click("Новый выезд");
  await click("К тарифам");
  await click("К датам");
  await back.click();
  await p.getByText("К датам").waitFor();
  await back.click();
  await p.getByText("К тарифам").waitFor();
  await back.click();
  await p.locator(".plan-month").waitFor();
  await back.click();
  await p.waitForURL(root + "booking");
  await p.close();
  console.log(browser.browserType().name(), width, "OK");
}
try {
  for (const engine of [chromium, webkit]) {
    const b = await engine.launch();
    try {
      for (const width of [1440, 390, 320, 820]) await check(b, width);
    } finally {
      await b.close();
    }
  }
} finally {
  server.httpServer.close();
  server.httpServer.closeAllConnections();
}
