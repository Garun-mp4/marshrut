// No real holds, passenger data or ticket changes.
import { chromium, webkit, firefox } from "playwright";
import assert from "node:assert/strict";
import { acceptDecision } from "./decide.mjs";
const base = process.env.MR_BASE || "http://localhost:5174",
  out = process.env.MR_LOCAL;
const trip = {
  id: 4,
  a: 0,
  b: 1,
  price: 145000,
  taken: {},
  free: 3,
  payment: "Наличные или карта",
  phase: "ready",
  delay: 0,
  carrier: "Северный берег",
  contact: "+7 000 000-00-00",
  driver: "Артём",
  reviews: [],
  bus: {
    name: "Стандарт",
    bagPrice: 15000,
    rows: [[1, 2, -1, 3]],
    limit: 3,
    units: 10,
    mass: 100000,
  },
  stops: [
    {
      city: "Астрахань",
      address: "Вокзальная площадь, 1",
      at: "2031-01-03T05:30:00Z",
      zone: "Europe/Astrakhan",
      coords: "46.363,48.056",
    },
    {
      city: "Кизляр",
      address: "Привокзальная площадь, 2",
      at: "2031-01-03T10:20:00Z",
      zone: "Europe/Moscow",
    },
  ],
};
const ticket = {
  id: 8,
  status: "confirmed",
  code: "DEMO-TRIP",
  trip,
  a: 0,
  b: 1,
  total: 145000,
  owner: true,
  history: [],
  created: trip.stops[0].at,
  people: [
    {
      id: 1,
      active: true,
      seat: 1,
      mine: true,
      code: "123ABC",
      fare: 145000,
      attendance: "ask",
    },
  ],
};
for (const engine of [chromium, webkit, firefox]) {
  const b = await engine.launch();
  try {
    const p = await b.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      serviceWorkers: "block",
      locale: "ru",
    });
    p.setDefaultTimeout(8000);
    const posts = [],
      errors = [];
    let expires;
    let unclaimed = false;
    let coming = false;
    p.on("pageerror", (err) => errors.push(err.message));
    await p.route("**/api/v1/**", (r) => {
      const req = r.request(),
        path = new URL(req.url()).pathname.slice(8);
      if (req.method() === "POST")
        posts.push({ path, data: req.postDataJSON() });
      if (path === "orders/8/attendance") coming = true;
      if (path === "traveler-link")
        return r.fulfill({ json: { token: "test-invite" } });
      if (path === "orders/8")
        return r.fulfill({
          json: {
            ...ticket,
            people: [
              {
                ...ticket.people[0],
                mine: !unclaimed,
                unclaimed,
                coming,
                attendance: coming ? null : "ask",
              },
            ],
          },
        });
      return r.fulfill({
        json:
          path === "me"
            ? { id: 2, name: "Руслан", phone: "70000000000" }
            : path === "orders"
              ? { id: 8 }
              : path === "holds"
                ? {
                    id: 8,
                    first: 1,
                    total: 145000,
                    expires:
                      expires || new Date(Date.now() + 300000).toISOString(),
                  }
                : path.includes("availability")
                  ? { items: [trip] }
                  : path === "personal"
                    ? { cases: [], grants: [] }
                    : { reviews: [] },
      });
    });
    const click = async (name) =>
      p
        .getByRole("button", { name, exact: typeof name === "string" })
        .first()
        .click();
    const question = p.locator(".decision-accept");
    const dialog = p.getByRole("dialog");
    const shot = async (label) => {
      await p.evaluate(() => document.fonts.ready);
      assert(
        await dialog.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            el.querySelector(".sheet-content").scrollWidth <=
              el.clientWidth + 1,
        ),
      );
      const pos = await question.boundingBox();
      assert(pos.y >= 0 && pos.y + pos.height <= p.viewportSize().height + 1);
      if (out && engine === chromium)
        await p.screenshot({ path: out + "/check-" + label + ".png" });
    };
    async function start() {
      await p.goto(base + "/app/trip/4?pair=0-1");
      await click("Выбрать место");
      await click(/Место 1,/);
      await click("Продолжить");
      await click("Заполнить пример");
      await click("Забронировать");
      await dialog.getByText("Всё верно?").waitFor();
    }
    await start();
    assert.deepEqual(
      posts.map((x) => x.path),
      ["holds"],
    );
    await dialog.getByText(/DEMO-000/).waitFor();
    for (const width of [320, 1280, 390]) {
      await p.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      await shot("review" + width);
    }
    await click("К правкам");
    await dialog.waitFor({ state: "detached" });
    assert.equal(posts.length, 1);
    assert.equal(await p.getByLabel(/Фамилия/).inputValue(), "Руслан Примеров");
    await click("Забронировать");
    await click(/Исправить данные/);
    await p.getByLabel(/Фамилия/).fill("Анна Примерова");
    await p.getByRole("radio", { name: "Женский" }).check();
    await click("Забронировать");
    await dialog.getByText("Анна Примерова").waitFor();
    await p.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(posts.length, 1);
    await click("Забронировать");
    await acceptDecision(p, "Подтвердить бронь");
    await p.waitForURL(base + "/app/orders/8");
    assert.equal(posts.length, 2);
    assert.equal(posts[1].data.people[0].name, "Анна Примерова");
    for (const [title, op] of [
      ["Да, поеду", "attendance"],
      ["Меня не посадили", "complaint"],
      ["Отменить", "cancel"],
    ]) {
      const count = posts.length;
      await click(title);
      await question.waitFor();
      if (op === "complaint") {
        assert(await question.isDisabled());
        await p.getByLabel("Опишите ситуацию").fill("Проверка");
      }
      await shot(op);
      await p.touchscreen.tap(10, 20);
      await dialog.waitFor({ state: "detached" });
      assert.equal(posts.length, count);
      await click(title);
      if (op === "complaint")
        await p.getByLabel("Опишите ситуацию").fill("Обращение");
      await acceptDecision(p);
      await p
        .getByText(op === "attendance" ? "Поездка подтверждена" : "Сохранено", {
          exact: true,
        })
        .waitFor();
      assert.equal(posts.length, count + 1);
      assert.equal(
        posts.at(-1).path,
        op === "complaint" ? op : "orders/8/" + op,
      );
      assert.equal(posts.at(-1).data.seatId, 1);
    }
    unclaimed = true;
    await p.reload();
    await click("Дать доступ попутчику");
    const phone = dialog.getByLabel("Почта попутчика");
    await phone.fill("+7 900");
    assert(await question.isDisabled());
    await phone.fill("guest@example.test");
    await acceptDecision(p);
    assert.equal(
      await dialog.getByLabel("Ссылка на поездку").inputValue(),
      base + "/app/invite#test-invite",
    );
    assert.deepEqual(posts.at(-1), {
      path: "traveler-link",
      data: { seatId: 1, email: "guest@example.test" },
    });
    await click("Закрыть");
    await p.goto(base + "/app/profile");
    await click("Выйти");
    await shot("logout");
    await click("Остаться");
    assert(!posts.some((x) => x.path === "auth/logout"));
    await p.clock.install();
    expires = new Date(Date.now() + 60000).toISOString();
    await start();
    await p.clock.fastForward(61000);
    await p.getByText(/Время удержания истекло/).waitFor();
    assert.equal(await dialog.count(), 0);
    assert.equal(posts.filter((x) => x.path === "orders").length, 1);
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      "review, correction, expiry, attendance, complaint, cancel, invitation, logout OK",
    );
  } finally {
    await b.close();
  }
}
