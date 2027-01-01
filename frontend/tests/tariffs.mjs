// Run against a fresh loopback rehearsal database with fixture accounts.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { signIn } from "./login.mjs";
import { acceptDecision } from "./decide.mjs";
const base = process.env.MR_BASE;
assert(
  /^http:\/\/localhost:\d+$/.test(base) &&
    !base.endsWith(":5173") &&
    process.env.MR_FIXTURES === "1",
);
const browser = await chromium.launch();
const errors = [];
async function login(role, path) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1050 },
    hasTouch: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(base + "/app/" + path);
  await signIn(page, role);
  return page;
}
const btn = (page, name) => page.getByRole("button", { name, exact: true });
const shot = async (p, label) => {
  if (process.env.MR_ADMIN_SHOTS)
    await p.screenshot({
      path: process.env.MR_ADMIN_SHOTS + "/" + label + ".png",
      fullPage: true,
      animations: "disabled",
    });
};
try {
  const p = await login(5, "admin");
  await p.locator(".ad-nav").getByText("Подписка", { exact: true }).click();
  const owner = await login(4, "company/1");
  await btn(owner, "Подписка").click();
  const names = (page) => page.locator(".rate-card h3").allTextContents();
  const cards = p.locator(".rate-card");
  await cards.first().waitFor();
  const write = async (fn) => {
    const response = p.waitForResponse((r) => r.url().endsWith("/admin/plan"));
    await fn();
    const r = await response;
    assert.equal(r.status(), 200, await r.text());
    await p
      .locator(".tariffs")
      .getByText("Сохраняем…")
      .waitFor({ state: "hidden" });
  };
  if (await btn(p, "Опубликовать").count()) {
    await btn(p, "Отменить").click();
    await write(() => acceptDecision(p));
  }
  const first = (await names(p))[0];
  const tag =
    (await cards.count()) > 1 ? " " + Date.now().toString().slice(-5) : "";
  const second = "Бизнес" + tag,
    third = "Премиум" + tag;
  const dialog = p.locator("dialog[open]");
  await btn(p, "Настроить").click();
  await dialog.getByLabel("Пробных слотов").fill("4");
  await write(() => btn(p, "Сохранить в черновик").click());
  await btn(p, "Создать тариф").click();
  await dialog.getByLabel("Название тарифа").fill(second);
  await dialog.getByLabel("Уровень тарифа").fill("2");
  await dialog.getByLabel("Способ расчёта").selectOption("pack");
  await dialog.getByLabel("Цена пакета").fill("4900");
  await dialog.getByLabel("Включено слотов").fill("5");
  await dialog.getByLabel("Максимум слотов").fill("10");
  await dialog.getByLabel("Дополнительный слот").fill("990");
  await write(() => btn(p, "Сохранить в черновик").click());
  await btn(p, "Копировать · " + second).click();
  await dialog.getByLabel("Название тарифа").fill(third);
  await dialog.getByLabel("Уровень тарифа").fill("3");
  await dialog.getByLabel("Цена пакета").fill("7900");
  await dialog.getByLabel("Максимум слотов").fill("25");
  await dialog.getByLabel("Включено слотов").fill("10");
  await write(() => btn(p, "Сохранить в черновик").click());
  await p.route("**/admin/plan", (route) => route.abort(), { times: 1 });
  await btn(p, "Выделить · " + second).click();
  await btn(p, "Повторить сохранение").waitFor();
  await write(() => btn(p, "Повторить сохранение").click());
  await p.reload();
  await p.locator(".rate-hot h3").getByText(second).waitFor();
  assert.equal((await names(owner)).includes(second), false);
  await shot(p, "tariffs");
  for (const width of [320, 390, 700, 701, 820, 821, 1280]) {
    await p.setViewportSize({ width, height: 960 });
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "page overflow " + width,
    );
    assert(
      await p
        .locator(".rate-card")
        .evaluateAll((items) =>
          items.every((x) => x.scrollWidth <= x.clientWidth + 1),
        ),
      "card overflow " + width,
    );
    if (width === 390) await shot(p, "tariffs-mobile");
  }
  await p.setViewportSize({ width: 390, height: 960 });
  const session = await p.context().newCDPSession(p);
  const touch = async (type, x, y) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
    });
  await cards
    .first()
    .evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 135));
  const top = await cards.first().locator(".rate-grip").boundingBox(),
    below = await cards.nth(1).boundingBox();
  await write(async () => {
    await touch("touchStart", top.x + 20, top.y + 20);
    await p.locator(".rate-ghost").waitFor({ timeout: 2000 });
    await touch("touchMove", top.x + 20, below.y + 120);
    await touch("touchEnd");
  });
  assert.equal((await names(p))[1], first);
  await write(() => btn(p, "Переместить раньше · " + first).click());
  await p.setViewportSize({ width: 1440, height: 1050 });
  await cards.last().locator(".rate-grip").scrollIntoViewIfNeeded();
  const from = await cards.last().locator(".rate-grip").boundingBox(),
    to = await cards.first().boundingBox();
  await p.mouse.move(from.x + 20, from.y + 20);
  await p.mouse.down();
  await p.mouse.move(to.x + 80, to.y + 90);
  await p.keyboard.press("Escape");
  await p.mouse.up();
  assert.equal((await names(p))[0], first);
  await write(async () => {
    await p.mouse.move(from.x + 20, from.y + 20);
    await p.mouse.down();
    await p.mouse.move(to.x + 80, to.y + 90, { steps: 10 });
    await p.mouse.up();
  });
  assert.equal((await names(p))[0], third);
  assert.equal(await p.locator(".rate-hot h3").textContent(), second);
  await write(() => cards.first().locator(".rate-grip").press("ArrowRight"));
  assert.equal((await names(p))[0], first);
  await write(() => cards.nth(1).locator(".rate-grip").press("ArrowRight"));
  assert.equal((await names(p))[1], second);
  await btn(p, "Предпросмотр").click();
  await p.getByLabel("Одновременно на линии").fill("7");
  await p
    .locator(".rate-hot .rate-price")
    .getByText(/6\s880/)
    .waitFor();
  const expected = await names(p);
  await btn(p, "Опубликовать").click();
  await write(() => acceptDecision(p));
  await owner.reload();
  await owner.locator(".rate-hot h3").waitFor();
  assert.deepEqual(await names(owner), expected);
  await shot(owner, "owner");
  await btn(p, "К редактированию").click();
  await cards.nth(1).getByRole("button", { name: "Изменить тариф" }).click();
  await dialog.getByLabel("Когда менять условия").waitFor();
  await dialog.getByRole("button", { name: "Закрыть", exact: true }).click();
  const tab = await p.context().newPage();
  await tab.goto(p.url());
  await tab.locator(".rate-card").first().waitFor();
  await btn(tab, "Создать тариф").click();
  await tab.getByLabel("Название тарифа").fill("Другая вкладка");
  await tab.getByLabel("Цена за слот").fill("2000");
  await btn(p, "В архив · " + third).click();
  await write(() => btn(p, "Закрыть продление").click());
  assert(!(await names(p)).includes(third));
  await btn(tab, "Сохранить в черновик").click();
  await btn(tab, "Загрузить свежую версию").waitFor({ timeout: 8000 });
  await btn(tab, "Загрузить свежую версию").click();
  assert.deepEqual(await names(tab), await names(p));
  await tab.close();
  await btn(p, "Отменить").click();
  await write(() => acceptDecision(p));
  assert.deepEqual(await names(p), expected);
  const other = await login(9, "company/2");
  await btn(other, "Подписка").click();
  await btn(other, "Начать пробный период").click();
  await acceptDecision(other);
  await other.getByLabel("Начало платной подписки").waitFor();
  await p.reload();
  await p.locator(".ad-nav").getByText("Перевозчики", { exact: true }).click();
  await p.locator(".ad-carrier").filter({ hasText: "Каспийский путь" }).click();
  await dialog.getByText("Управление подпиской", { exact: true }).click();
  await dialog
    .getByRole("combobox", { name: "Действие" })
    .selectOption("discount");
  await dialog.getByLabel("Скидка, %").fill("15");
  await dialog.getByLabel("Причина изменения").fill("Учебный сценарий");
  await btn(p, "Проверить изменения").click();
  await acceptDecision(p);
  await dialog.getByText(/скидка 15%/).first().waitFor();
  await other
    .getByText(/скидка 15%/)
    .first()
    .waitFor();
  assert.deepEqual(errors, []);
  console.log("draft, reorder, preview, publication, archive, undo, widths OK");
} finally {
  await browser.close();
}
