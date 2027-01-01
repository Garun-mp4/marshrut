import { acceptDecision } from "./decide.mjs";
// Synthetic accounts only. Both reads and writes stay inside Playwright.
import { chromium, webkit, firefox } from "playwright";
import assert from "node:assert/strict";
import sharp from "sharp";
const base = process.env.MR_BASE || "http://localhost:5174",
  out = process.env.MR_LOCAL;
const carrier = {
  role: "driver",
  carrier_id: 1,
  carrier__name: "Северный берег",
  editor: true,
};
const photo = (
  await sharp({
    create: { width: 16, height: 16, channels: 3, background: "#0071e3" },
  })
    .jpeg()
    .toBuffer()
).toString("base64");
const order = {
  id: 7,
  a: 0,
  b: 1,
  status: "confirmed",
  people: [{ active: true, seat: 12, ticket: true }],
  trip: {
    phase: "ready",
    delay: 0,
    stops: ["Астрахань", "Кизляр"].map((city, i) => ({
      city,
      zone: "Europe/Astrakhan",
      at: new Date(Date.now() + 86400000 + i * 14400000).toISOString(),
    })),
  },
};
for (const engine of [chromium, webkit, firefox]) {
  const browser = await engine.launch();
  try {
    const p = await browser.newPage({
      hasTouch: true,
      serviceWorkers: "block",
      locale: "ru-RU",
    });
    p.setDefaultTimeout(8500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const user = {
      id: 1,
      name: "Руслан",
      email: "anna@example.test",
      verified: true,
      phone: "70000000000",
      prefs: {},
      roles: [],
      profile: {},
    };
    const personal = { cases: [], grants: [] };
    let orders = [
      order,
      {
        ...order,
        id: 8,
        trip: { ...order.trip, delay: 60 },
        people: [
          {
            active: true,
            seat: 5,
            mine: true,
            offer: { decision: "pending", new: 8 },
          },
          {
            active: true,
            seat: 6,
            mine: false,
            offer: { decision: "pending", new: 9 },
          },
        ],
      },
    ];
    await p.route("**/api/v1/**", (r) => {
      const req = r.request();
      const url = new URL(req.url()),
        path = url.pathname.slice(8);
      const data = req.postDataJSON() || {};
      const reply = (json) => r.fulfill({ json });
      if (path === "driver" || path === "cities" || path === "trips")
        return reply([]);
      if (path === "me") return reply(user);
      if (path === "orders") return reply(orders);
      if (path === "personal") return reply(personal);
      if (path === "profile") {
        if ("identity" in data) user.profile = data.identity || {};
        if ("prefs" in data) user.prefs = data.prefs;
        return reply({});
      }
      if (path === "companion") return reply({ token: "demo-test" });
      if (path === "appeal") {
        personal.cases[0].closed = false;
        return reply({});
      }
      if (path === "auth/contact") {
        user.phone = data.phone;
        return reply({});
      }
      if (path === "work")
        return reply({
          p: { ready: true },
          editor: url.searchParams.get("carrier") === "1",
          vehicles: [],
          alerts: [],
          public: {
            name: "Артём Примеров",
            avatar: url.searchParams.get("carrier") === "1" ? photo : null,
            years: 15,
            reviews: [{ score: 4.8 }],
          },
        });
      return reply({});
    });
    const button = (name) =>
      p.getByRole("button", { name, exact: typeof name === "string" });
    const close = () => button("Закрыть").click();
    const dialog = p.getByRole("dialog");
    const account = p.locator(".appbar .profile-link");
    const avatar = account.locator(".profile-avatar");
    const checkHeader = async (width) => {
      await p.setViewportSize({ width, height: 844 });
      await account.waitFor();
      await p.evaluate(() => document.fonts.ready);
      assert.equal(
        await account.locator(".profile-link-name").textContent(),
        user.name,
      );
      assert(
        await account.evaluate((link) => {
          const bar = link.closest(".appbar");
          const pill = link.querySelector(".profile-pill");
          const label = link.querySelector(".profile-link-name");
          return (
            bar.clientHeight === 56 &&
            bar.scrollWidth <= bar.clientWidth &&
            link.clientHeight >= 44 &&
            pill.clientHeight === 36 &&
            pill.querySelector(".profile-avatar").clientWidth === 28 &&
            label.clientWidth >= 28 &&
            (label.clientWidth >= label.scrollWidth ||
              getComputedStyle(label).textOverflow === "ellipsis")
          );
        }),
        engine.name() + " header at " + width,
      );
    };
    const shot = async (label) => {
      await p.evaluate(() => document.fonts.ready);
      assert(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            Array.from(
              document.querySelectorAll(
                "dialog[open], .sheet-content, .profile-row",
              ),
            ).every((el) => el.scrollWidth <= el.clientWidth + 1),
        ),
        label,
      );
      if (out && engine === chromium)
        await p.screenshot({
          path: out + "/account-" + label + ".png",
          animations: "disabled",
        });
    };
    user.name = "Александра-Екатерина Примерова";
    await p.goto(base + "/");
    await checkHeader(821);
    await p.locator('.appbar .feed-entry[href="/app/notices"]').waitFor();
    await checkHeader(390);
    await button("Меню").click();
    const nav = p.getByRole("navigation", { name: "Основные разделы" });
    await nav.getByText("Для водителей").click();
    await p.getByRole("heading", { name: "Стать водителем" }).waitFor();
    await p.goBack();
    await p.locator(".hero").waitFor();
    assert(await nav.isHidden());
    await account.click();
    await p.waitForURL(base + "/app/profile");
    for (const width of [320, 374, 375, 390, 700, 701, 820, 821, 1280])
      await checkHeader(width);
    assert.equal(await avatar.textContent(), "АП");
    assert.equal(
      await account.getAttribute("aria-label"),
      "Профиль, " + user.name,
    );
    user.name = "Руслан";
    for (const width of [320, 390, 1280]) {
      await p.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      await p.goto(base + "/app/profile");
      assert.equal(
        await p.locator(".current-trip").getAttribute("href"),
        "/app/orders/7",
      );
      const offer = p.locator(".reply-link");
      assert.equal(
        await offer.getAttribute("href"),
        "/app/orders/8#replacement",
      );
      assert.match(await offer.innerText(), /№ 5$/);
      await shot("ticket" + width);
      await button(/^Данные пассажира/).click();
      await dialog.waitFor();
      await shot("form" + width);
      await button("Сохранить").click();
      await p.getByText("Укажите фамилию и имя").waitFor();
      await button("Заполнить пример").click();
      await button("Сохранить").click();
      const question = p.getByRole("dialog", {
        name: "Сохранить данные пассажира?",
      });
      await question.getByRole("button", { name: "Назад" }).click();
      await question.waitFor({ state: "detached" });
      assert(!user.profile?.number);
      assert.equal(
        await p.getByLabel(/Фамилия/).inputValue(),
        "Руслан Примеров",
      );
      await button("Сохранить").click();
      await acceptDecision(p);
      await p.getByText("Данные пассажира сохранены").waitFor();
      assert.equal(user.profile.number, "DEMO-000");
      assert(
        !(await p
          .locator(".account-home")
          .innerText()
          .then((t) => t.includes("DEMO-000"))),
      );
      await button(/^Уведомления/).click();
      await shot("notifications" + width);
      const toggle = p.getByRole("switch", { name: "Перед поездкой" });
      await toggle.uncheck();
      await p.keyboard.press("Escape");
      await button(/^Уведомления/).click();
      assert(await toggle.isChecked());
      await toggle.uncheck();
      await button("Сохранить").click();
      await acceptDecision(p);
      await p.getByText("Включено 1 из 3").waitFor();
      assert.equal(user.profile.number, "DEMO-000");
      await button(/^Данные пассажира/).click();
      await button("Удалить сохранённые данные").click();
      await button("Отмена").click();
      assert.equal(
        await p.getByLabel(/Фамилия/).inputValue(),
        "Руслан Примеров",
      );
      await button("Удалить сохранённые данные").click();
      await button("Удалить").click();
      await p.getByText("Данные пассажира удалены").waitFor();
      assert.equal(user.prefs.before, false);
      user.prefs = {};
    }
    await p.setViewportSize({ width: 390, height: 844 });
    await button(/^Попутчики/).click();
    await p.getByLabel("Почта взрослого").fill("friend@example.test");
    await button("Создать одноразовую ссылку").click();
    await acceptDecision(p);
    assert.equal(
      await p.getByLabel("Ссылка для приглашения").inputValue(),
      base + "/app/invite#demo-test",
    );
    await button("Готово").click();
    user.phone = "";
    await p.locator('a[href="/app/security"]').click();
    await p.reload();
    await button("Добавить телефон").waitFor();
    await p.getByRole("img", { name: "Почта подтверждена" }).waitFor();
    await p.getByText("Не указан", { exact: true }).waitFor();
    for (const width of [320, 390, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      await shot("security" + width);
      assert(
        await p
          .locator(".security-list button")
          .evaluateAll(
            (buttons) =>
              buttons.length === 5 &&
              buttons.every(
                (b) =>
                  b.offsetHeight >= 44 && b.scrollWidth <= b.clientWidth + 1,
              ),
          ),
      );
    }
    await p.setViewportSize({ width: 390, height: 844 });
    await button("Добавить телефон").click();
    await p.getByLabel("Телефон", { exact: true }).fill("+7 000 000-00-03");
    await p.getByLabel("Текущий пароль", { exact: true }).fill("fixture");
    await button("Сохранить телефон").click();
    await p.getByText("Телефон сохранён.").waitFor();
    assert.equal(user.phone, "+7 000 000-00-03");
    await p.getByText(user.phone, { exact: true }).waitFor();
    await button("Изменить телефон").click();
    assert.equal(
      await p.getByLabel("Телефон", { exact: true }).inputValue(),
      user.phone,
    );
    await p.locator("form").getByRole("button", { name: "Назад" }).click();
    assert(
      await button("Изменить телефон").evaluate(
        (el) => el === document.activeElement,
      ),
    );
    const others = "Выйти на других устройствах";
    let attempts = 0;
    await p.route("**/api/v1/auth/sessions", (r) =>
      ++attempts === 1 ? r.abort() : r.fulfill({ json: {} }),
    );
    await button(others).click();
    await button("Отмена").click();
    assert.equal(attempts, 0);
    await button(others).click();
    await acceptDecision(p, others);
    await p
      .getByRole("alert")
      .filter({ hasText: "Не удалось выйти" })
      .waitFor();
    await button(others).click();
    await acceptDecision(p, others);
    await p.getByText(/Вы остались в аккаунте/).waitFor();
    assert.equal(attempts, 2);
    await button("Выйти на этом устройстве").click();
    await button("Остаться").click();
    await button("Изменить почту").waitFor();
    await button("Назад").click();
    orders = [];
    personal.cases = [
      {
        id: 1,
        kind: "Жалоба на отзыв",
        closed: true,
        detail: { resolution: "Проверено" },
      },
    ];
    user.roles = [
      { ...carrier, role: "owner" },
      {
        ...carrier,
        carrier_id: 2,
        role: "dispatch",
        carrier__name: "Пригородный экспресс",
      },
    ];
    user.admin = true;
    await p.reload();
    for (const target of ["company/1", "company/2", "admin"])
      await p.locator('.account-home a[href="/app/' + target + '"]').waitFor();
    await shot("owner");
    await button(/^Мои обращения/).click();
    await button("Обжаловать").click();
    await p.getByLabel("Основание пересмотра").fill("Проверка");
    await button("Отправить").click();
    await acceptDecision(p);
    await p.getByText("На рассмотрении", { exact: true }).waitFor();
    await close();
    user.admin = false;
    user.roles = [carrier];
    user.name = "Артём";
    for (const width of [320, 390, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      await p.goto(base + "/app/driver/cab/profile");
      await p.getByText("4,8 из 5").waitFor();
      await checkHeader(width);
      await avatar.locator("img").evaluate((img) => img.decode());
      await shot("driver" + width);
      await p.locator(".mode-options").getByText("Пассажир").click();
      await p.locator('.account[href="/app/profile"]').click();
      await button(/^Данные пассажира/).waitFor();
      assert.equal(await avatar.locator("img").count(), 0);
      assert.equal(await avatar.textContent(), "А");
      await p.locator(".mode-options").getByText("Панель водителя").click();
      await p.locator('.account[href="/app/driver/cab/profile"]').click();
      await p.locator(".work-menu").getByText("Бронирование").waitFor();
    }
    user.roles.push({
      ...carrier,
      editor: false,
      carrier_id: 2,
      carrier__name: "Восток",
    });
    await p.reload();
    await p.getByRole("combobox", { name: "Перевозчик" }).selectOption("2");
    await p.getByText("Назначенный транспорт").waitFor();
    assert.equal(await avatar.locator("img").count(), 0);
    assert.equal(await p.getByText("Продажа билетов").count(), 0);
    await p.locator(".work-menu").getByText("Машины").click();
    await p.getByText("Назначенные машины").waitFor();
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      "profiles, settings, phone, companions, appeals, roles, permissions OK",
    );
  } finally {
    await browser.close();
  }
}
