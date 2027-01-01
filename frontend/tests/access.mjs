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
    const title = {
      register: "Подтвердите почту",
      email: "Подтвердите новую почту",
      reset: "Восстановите доступ",
    }[purpose];
    if (!Text.startsWith(title)) continue;
    const code = Text.match(/^[0-9]{6}$/m)?.[0];
    if (code && Text.includes("Код действует")) return code;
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
async function withoutDictionary(browser) {
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    await page.route("**/strength-*.js", (route) => route.abort());
    await page.goto(base + "/app/profile");
    await click(page, "Создать аккаунт");
    const first = await fresh(page);
    await fill(page, "Новый пароль", "Киви-82_Фьорд$Клён!Век");
    await page.getByText(/оценка недоступна/).waitFor();
    assert(first !== (await fresh(page)));
    await fill(page, "Новый пароль", "Пример");
    await page.locator('.password-meter[data-level="1"]').waitFor();
    await fresh(page);
    assert(await btn(page, "Скопировать пароль").isEnabled());
  } finally {
    await page.close();
  }
}
async function registrationSuccess(browser, animated) {
  const p = await browser.newPage({
    reducedMotion: animated ? "no-preference" : "reduce",
  });
  try {
    await p.goto(base + "/app/registered");
    await p.waitForURL(base + "/app/profile");
    const email = randomUUID() + "@example.test";
    await click(p, "Создать аккаунт");
    await fill(p, "Имя", "Анна");
    await fill(p, "Электронная почта", email);
    await fresh(p);
    await click(p, "Зарегистрироваться");
    await see(p, "Проверьте почту");
    await fill(p, "Код из письма", await letter(email, "register"));
    await see(p, "Аккаунт успешно создан");
    assert.equal(await p.locator("header, .demo, form").count(), 0);
    assert.equal(await p.locator("main a").count(), 1);
    assert.equal(await p.evaluate(() => document.activeElement.tagName), "H1");
    const mark = p.locator(".registered-mark");
    assert.equal(
      await mark.evaluate(
        (el) => getComputedStyle(el).animationName !== "none",
      ),
      animated,
    );
    await p.evaluate(() =>
      Promise.all(document.getAnimations().map((a) => a.finished)),
    );
    await layout(p, "registered", animated);
    await p.reload();
    await see(p, "Аккаунт успешно создан");
    const profile = p.getByRole("link", { name: "Перейти в профиль" });
    if (animated) {
      await p.keyboard.press("Tab");
      assert(await profile.evaluate((el) => el === document.activeElement));
      await p.keyboard.press("Enter");
    } else if (browser.browserType() === webkit) {
      // WebKit may skip links when tabbing, depending on platform settings.
      await profile.press("Enter");
    } else {
      await profile.click();
    }
    await p.waitForURL(base + "/app/profile");
    await p.goBack();
    assert(!p.url().endsWith("/app/registered"));
  } finally {
    await p.close();
  }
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
          [
            ...document.querySelectorAll(
              ".auth-form button, .security-list button",
            ),
          ].every((b) => b.scrollWidth <= b.clientWidth + 1),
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
async function securityHover(page) {
  const buttons = page.locator(".security button");
  const geometry = () =>
    buttons.evaluateAll((items) =>
      items.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        const { padding, backgroundClip, textDecorationLine } =
          getComputedStyle(button);
        return {
          x,
          y,
          width,
          height,
          padding,
          backgroundClip,
          textDecorationLine,
        };
      }),
    );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const width of [1280, 320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.mouse.move(0, 0);
    const before = await geometry();
    assert.equal(before.length, 6);
    for (const [i, button] of (await buttons.all()).entries()) {
      await button.hover();
      assert(await button.evaluate((el) => el.matches(":hover")));
      assert.deepEqual(await geometry(), before, `Hover ${i} at ${width}px`);
    }
    await page.mouse.move(0, 0);
    assert.deepEqual(await geometry(), before);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
}
for (const [i, engine] of [chromium, firefox, webkit].entries()) {
  const registrationBrowser = await engine.launch();
  try {
    await registrationSuccess(registrationBrowser, i === 0);
  } finally {
    await registrationBrowser.close();
  }
  const browser = await engine.launch();
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  ctx.setDefaultTimeout(15000);
  const email = randomUUID() + "@example.test",
    next = randomUUID() + "@example.test";
  const errors = [];
  ctx.on("page", (p) => p.on("pageerror", (e) => errors.push(e.name)));
  const p = await ctx.newPage();
  try {
    await withoutDictionary(browser);
    const date = new Date(Date.now() + (4 + 24 * (4 + i)) * 3600000)
      .toISOString()
      .slice(0, 10);
    await p.goto(base + "/app?date=" + date);
    await p.locator(".trip-link").last().click();
    await click(p, "Выбрать место");
    await p.locator(".chair.free").first().click();
    await click(p, "Продолжить");
    await btn(p, "Создать аккаунт").waitFor();
    if (i === 0) {
      await p.evaluate(() => navigator.serviceWorker.ready);
      await p.waitForFunction(() => !!navigator.serviceWorker.controller);
      assert(
        await p.evaluate(async () => {
          const names = (await caches.keys()).filter((k) =>
            k.startsWith("marshrut-"),
          );
          const urls = await (await caches.open(names[0])).keys();
          return urls.some((r) => r.url.includes("/strength-"));
        }),
      );
    }
    await layout(p, "login", !i);
    await click(p, "Создать аккаунт");
    await field(p, "Имя").waitFor();
    await p.goBack();
    await btn(p, "Создать аккаунт").waitFor();
    await click(p, "Создать аккаунт");
    await field(p, "Имя").waitFor();
    await layout(p, "register", !i);
    if (i === 0) {
      await ctx.setOffline(true);
      await fill(p, "Новый пароль", "Киви-82_Фьорд$Клён!Век");
      await p.locator('.password-meter[data-level="3"]').waitFor();
      await ctx.setOffline(false);
    }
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
    assert.equal(await p.getByText("Пароли не совпадают").count(), 0);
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
    await layout(p, "code", !i);
    const q = p;
    const code = await letter(email, "register");
    const inputCode = field(q, "Код из письма");
    if (i === 0) {
      await inputCode.fill(code === "000000" ? "111111" : "000000");
      await q.getByText(/Код не подошёл/).waitFor();
    }
    await inputCode.fill(code.slice(0, 3) + " " + code.slice(3));
    await q.getByRole("link", { name: "Продолжить бронирование" }).click();
    await btn(q, "Удержать места на 10 минут").waitFor();
    await click(q, "Удержать места на 10 минут");
    await click(q, "Заполнить пример");
    await click(q, "Забронировать");
    await acceptDecision(q, "Перейти к оплате");
    await q.getByRole("button", { name: /^Оплатить / }).click();
    const booked = "Бронь подтверждена";
    await see(q, booked);
    const ticket = q.url();
    assert(ticket.startsWith(base + "/app/orders/"));
    const other = await browser.newPage();
    other.setDefaultTimeout(10000);
    await other.goto(ticket);
    await login(other, email, password);
    await see(other, booked);
    await q.goto(base + "/app/security");
    const others = "Выйти на других устройствах";
    await btn(q, others).waitFor();
    await layout(q, "security", !i);
    await securityHover(q);
    await click(q, others);
    await acceptDecision(q, others);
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
    await fill(q, "Код из письма", await letter(next, "email"));
    await see(q, "Новая почта подтверждена.");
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
    await fill(other, "Код из письма", await letter(next, "reset"));
    const result = await fresh(other);
    await click(other, "Сохранить пароль");
    await field(other, "Электронная почта").waitFor();
    await q.reload();
    await field(q, "Электронная почта").waitFor();
    await login(other, next, result);
    await see(other, booked);
    await other.goto(base + "/app/profile");
    if (i === 0) {
      // The invitation survives confirmation in the initiating tab.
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
      await fresh(guest);
      await click(guest, "Зарегистрироваться");
      await see(guest, "Проверьте почту");
      await fill(guest, "Код из письма", await letter(recipient, "register"));
      await guest.getByRole("link", { name: "Открыть приглашение" }).click();
      await see(guest, "Данные попутчика");
      assert(guest.url() === invitation);
      await guest.close();
      await other.goto(base + "/app/profile");
    }
    await other.goto(base + "/app/security");
    await click(other, "Выйти на этом устройстве");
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
