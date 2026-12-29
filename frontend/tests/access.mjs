import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, firefox, webkit } from "playwright";
import { acceptDecision } from "./decide.mjs";
const { MR_BASE: base, MR_MAIL_URL: mail, MR_LOCAL: dir } = process.env;
for (const url of [base, mail])
  assert(
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url) &&
      !url.endsWith(":5173"),
  );
async function letter(email, purpose) {
  const list = await (await fetch(mail + "/api/v1/messages?limit=100")).json();
  for (const row of list.messages.filter((m) => m.To[0].Address === email)) {
    const { Text } = await (
      await fetch(mail + "/api/v1/message/" + row.ID)
    ).json();
    const url = Text.match(/http[^\s]+\/app\/access#\w+\/[\w-]+/)?.[0];
    if (url?.includes("#" + purpose + "/")) {
      assert(new URL(url).origin === base);
      return url;
    }
  }
  throw Error("Нет письма " + purpose);
}
const btn = (p, name) => p.getByRole("button", { name, exact: true });
const field = (p, name) => p.getByLabel(name, { exact: true });
const click = (p, name) => btn(p, name).click();
const fill = (p, name, v) => field(p, name).fill(v);
const see = (p, name) => p.getByText(name, { exact: true }).waitFor();
async function login(p, email, password) {
  await fill(p, "Электронная почта", email);
  await fill(p, "Пароль", password);
  await click(p, "Войти");
}
async function fresh(p) {
  await click(p, "Сгенерировать надёжный пароль");
  await p.getByText(/Пароль создан/).waitFor();
  await p.locator('.password-meter[data-level="3"]').waitFor();
  const pass = await field(p, "Новый пароль").inputValue();
  assert(
    pass.length === 20 &&
      pass === (await field(p, "Повторите пароль").inputValue()),
  );
  return pass;
}
async function layout(p, stage, shot) {
  for (const width of [
    320, 375, 390, 430, 700, 701, 768, 820, 821, 1024, 1280, 1440,
  ]) {
    await p.setViewportSize({ width, height: 854 });
    await p.evaluate(() => document.fonts.ready);
    assert(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth + 1 &&
          [...document.querySelectorAll(".auth-form button")].every(
            (b) => b.scrollWidth <= b.clientWidth + 1,
          ),
      ),
      stage + " " + width,
    );
    if (shot && [390, 1280].includes(width))
      await p.screenshot({
        path: dir + "/" + stage + "-" + width + ".png",
        fullPage: true,
        animations: "disabled",
      });
  }
  await p.setViewportSize({ width: 390, height: 844 });
}
for (const [i, engine] of [chromium, firefox, webkit].entries()) {
  const browser = await engine.launch();
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  ctx.setDefaultTimeout(15000);
  const email = randomUUID() + "@example.test",
    next = randomUUID() + "@example.test";
  const errors = [];
  ctx.on("page", (p) => p.on("pageerror", (e) => errors.push(e.name)));
  const p = await ctx.newPage();
  const heavy = [];
  ctx.on("request", (r) => {
    if (r.url().includes("/strength-")) heavy.push(true);
  });
  try {
    const date = new Date(Date.now() + (4 + 24 * (4 + i)) * 3600000)
      .toISOString()
      .slice(0, 10);
    await p.goto(base + "/app?date=" + date);
    await p.locator(".trip-link").last().click();
    await click(p, "Выбрать место");
    await p.locator(".chair.free").first().click();
    await click(p, "Продолжить");
    await btn(p, "Создать аккаунт").waitFor();
    assert.equal(heavy.length, 0);
    await layout(p, "login", !i);
    await click(p, "Создать аккаунт");
    await field(p, "Имя").waitFor();
    await p.goBack();
    await btn(p, "Создать аккаунт").waitFor();
    await click(p, "Создать аккаунт");
    await field(p, "Имя").waitFor();
    await layout(p, "register", !i);
    await fill(p, "Имя", "Анна");
    await fill(p, "Электронная почта", email);
    const input = field(p, "Новый пароль");
    const size = () =>
      p.locator(".new-password").evaluate((el) => el.offsetHeight);
    const initial = await size();
    await input.fill("Маяк2-Я");
    await p.locator('.password-meter[data-level="1"]').waitFor();
    assert.equal(initial, await size());
    await input.selectText();
    await input.press("Backspace");
    await p.keyboard.insertText("Маяк2-Ян");
    await p.locator('.password-meter[data-level="2"]').waitFor();
    await click(p, "Показать пароль");
    assert.equal(await input.inputValue(), "Маяк2-Ян");
    await click(p, "Скрыть пароль");
    await fill(p, "Повторите пароль", "нет");
    await click(p, "Зарегистрироваться");
    await see(p, "Пароли не совпадают");
    assert(
      await field(p, "Повторите пароль").evaluate(
        (el) => el === document.activeElement,
      ),
    );
    await fresh(p);
    await p.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async () => {
            throw Error();
          },
        },
      }),
    );
    await click(p, "Скопировать пароль");
    await p.getByText(/Копирование запрещено/).waitFor();
    const password = await fresh(p);
    if (i === 0) {
      await ctx.setOffline(true);
      await click(p, "Зарегистрироваться");
      await p.getByText(/Нет ответа/).waitFor();
      assert((await input.inputValue()) === password);
      await ctx.setOffline(false);
    }
    await click(p, "Зарегистрироваться");
    await see(p, "Проверьте почту");
    const q = await ctx.newPage();
    await q.goto(await letter(email, "register"));
    await field(q, "Пароль").waitFor();
    assert(!q.url().includes("#"));
    await fill(q, "Пароль", password);
    await click(q, "Подтвердить и войти");
    await btn(q, "Удержать места на 5 минут").waitFor();
    await p.bringToFront();
    await btn(p, "Удержать места на 5 минут").waitFor();
    await q.bringToFront();
    await click(q, "Удержать места на 5 минут");
    await click(q, "Заполнить пример");
    await click(q, "Забронировать");
    await acceptDecision(q, "Подтвердить бронь");
    const booked = "Бронь подтверждена";
    await see(q, booked);
    if (i === 0) {
      await p.bringToFront();
      await p.getByText(/Места уже недоступны/).waitFor();
      await click(p, "Вернуться к выбору мест");
      await p.locator(".cabin").waitFor();
    }
    const ticket = q.url();
    assert(ticket.startsWith(base + "/app/orders/"));
    const other = await browser.newPage();
    other.setDefaultTimeout(10000);
    await other.goto(ticket);
    await login(other, email, password);
    await see(other, booked);
    await q.goto(base + "/app/security");
    await click(q, "Завершить другие сеансы");
    await q.getByText(/Вы остались/).waitFor();
    await other.reload();
    await field(other, "Электронная почта").waitFor();
    await q.reload();
    await click(q, "Изменить пароль");
    await fill(q, "Текущий пароль", password);
    const changed = await fresh(q);
    await click(q, "Сменить пароль");
    await click(q, "Изменить почту");
    await fill(q, "Новая почта", next);
    await fill(q, "Текущий пароль", changed);
    await click(q, "Отправить письмо");
    await see(q, "Проверьте почту");
    await login(other, email, changed);
    await see(other, booked);
    await q.goto(await letter(next, "email"));
    await fill(q, "Пароль", changed);
    await click(q, "Подтвердить и войти");
    await see(q, next);
    const notices = await (
      await fetch(mail + "/api/v1/messages?limit=100")
    ).json();
    assert(
      notices.messages.some(
        (row) =>
          row.To[0].Address === email && row.Subject.includes("Смена почты"),
      ),
    );
    await other.reload();
    await click(other, "Забыли пароль?");
    await fill(other, "Электронная почта", next);
    await click(other, "Получить письмо");
    await see(other, "Проверьте почту");
    await other.goto(await letter(next, "reset"));
    const result = await fresh(other);
    await click(other, "Сохранить пароль");
    await field(other, "Электронная почта").waitFor();
    await q.reload();
    await field(q, "Электронная почта").waitFor();
    await login(other, next, result);
    await see(other, booked);
    await other.goto(base + "/app/profile");
    if (i === 0) {
      // Open an invitation as a guest, then verify the mailbox on a
      // separate device with no shared history, cookies or browser storage.
      const recipient = randomUUID() + "@example.test";
      await other.getByRole("button", { name: /^Попутчики/ }).click();
      await fill(other, "Почта взрослого", recipient);
      await click(other, "Создать одноразовую ссылку");
      await acceptDecision(other);
      const invitation = await field(
        other,
        "Ссылка для приглашения",
      ).inputValue();
      assert(invitation.startsWith(base + "/app/invite#"));
      const guest = await browser.newPage();
      await guest.goto(invitation);
      await click(guest, "Создать аккаунт");
      await fill(guest, "Имя", "Елена");
      await fill(guest, "Электронная почта", recipient);
      const secret = await fresh(guest);
      await click(guest, "Зарегистрироваться");
      await see(guest, "Проверьте почту");
      const device = await browser.newPage();
      const confirmation = await letter(recipient, "register");
      await device.goto(confirmation);
      await fill(device, "Пароль", secret);
      await click(device, "Подтвердить и войти");
      await see(device, "Данные попутчика");
      assert(device.url() === invitation);
      await guest.goto(confirmation);
      await fill(guest, "Пароль", secret);
      await click(guest, "Подтвердить и войти");
      await guest.getByText(/Ссылка устарела/).waitFor();
      await device.close();
      await guest.close();
      await other.goto(base + "/app/profile");
    }
    await click(other, "Выйти");
    await acceptDecision(other, "Выйти");
    await other.waitForURL(base + "/app");
    assert(
      await other.evaluate(async () => {
        const store = await new Promise((resolve) => {
          const open = indexedDB.open("marshrut");
          open.onsuccess = () => resolve(open.result);
        });
        const keys = await new Promise((resolve) => {
          const r = store
            .transaction("local")
            .objectStore("local")
            .getAllKeys();
          r.onsuccess = () => resolve(r.result);
        });
        const urls = await Promise.all(
          (await caches.keys()).map(async (k) =>
            (await (await caches.open(k)).keys()).map((q) => q.url),
          ),
        );
        return (
          !keys.some((k) => k.startsWith("orders")) &&
          !urls.flat().some((url) => url.includes("/api/"))
        );
      }),
    );
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      "mail, seats, purchase, ticket, sessions, email, reset, logout, widths OK",
    );
  } finally {
    await browser.close();
  }
}
