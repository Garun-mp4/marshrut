// The ticket fixture uses only synthetic data. Never modify a live order.
import { chromium, webkit, firefox } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const base = process.env.MR_BASE || "http://localhost:5174";
const output = process.env.MR_LOCAL;
const trip = {
  id: 4,
  driver: "Артём",
  carrier: "Северный берег",
  contact: "+7 000 000-00-00",
  bus: { name: "Стандарт · М100РТ" },
  demo: true,
  phase: "ready",
  delay: 0,
  stops: [
    {
      at: "2031-01-03T05:30:00Z",
      city: "Астрахань",
      zone: "Europe/Astrakhan",
      address: "Вокзальная площадь, 1",
      landmark: "Синий навес у главного входа",
      coords: "46.363,48.056",
    },
    {
      at: "2031-01-03T10:20:00Z",
      city: "Кизляр",
      zone: "Europe/Moscow",
      address: "Привокзальная площадь, 2",
    },
  ],
};
const person = {
  id: 1,
  seat: 12,
  active: true,
  fare: 160000,
  code: "8D39E5",
  bags: 1,
  units: 1,
  hand: true,
  mine: true,
};
const booking = {
  id: "test",
  trip,
  people: [person],
  status: "confirmed",
  code: "B458F5",
  owner: true,
  total: 160000,
  a: 0,
  b: 1,
  history: [
    { kind: "ticket", at: "2031-01-02T06:00:00Z", text: "Проверьте поездку." },
    {
      kind: "delay",
      at: "2031-01-02T07:00:00Z",
      text: "Отправление перенесли на 10:10.",
    },
  ],
  created: "2031-01-02T05:50:00Z",
};
for (const engine of [chromium, webkit, firefox]) {
  const b = await engine.launch();
  try {
    const p = await b.newPage({
      viewport: { width: 390, height: 844 },
      serviceWorkers: "block",
      hasTouch: true,
    });
    p.setDefaultTimeout(9000);
    let order = booking;
    await p.route("**/api/v1/**", (r) =>
      r.fulfill({
        json: r.request().url().endsWith("/me")
          ? { id: 123, name: "Руслан" }
          : r.request().url().endsWith("/orders/test")
            ? order
            : {
                name: "Артём",
                years: 15,
                reviews: [5, 5, 5, 5, 4].map((score) => ({
                  score,
                  ratings: [],
                })),
              },
      }),
    );
    await p.addInitScript(() => {
      window.print = () => (window.printCalled = true);
    });
    p.on("pageerror", (err) => console.error(err.message));
    const view = async (width, height, label) => {
      await p.setViewportSize({ width, height });
      await p.locator(".ticket-stub").first().waitFor();
      await p.evaluate(() => document.fonts.ready);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      if (output)
        await p.screenshot({
          path: output + "/pass-" + engine.name() + width + label + ".png",
        });
    };
    const save = async (label) => {
      const [file] = await Promise.all([
        p.waitForEvent("download"),
        p.getByRole("button", { name: "Скачать PDF" }).click(),
      ]);
      assert.equal(file.suggestedFilename(), "MARSHRUT-B458F5.pdf");
      if (output)
        await file.saveAs(output + "/pass-" + engine.name() + label + ".pdf");
      const bytes = await readFile(await file.path());
      assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
      assert.equal(
        (bytes.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length,
        order.people.length,
      );
    };
    await p.goto(base + "/app/orders/test");
    await view(390, 844, "single");
    assert((await p.locator(".pass-total").boundingBox()).y < 780);
    assert.equal(await p.locator(".ticket-stub svg[role=img]").count(), 1);
    const qr = p.getByRole("button", { name: /Увеличить код пассажира/ });
    await qr.click();
    const dialog = p.getByRole("dialog");
    await dialog.getByText(person.code, { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "Закрыть" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert(await qr.evaluate((el) => document.activeElement === el));
    const extras = p.locator(".ticket-extras");
    await p.setViewportSize({ width: 1280, height: 800 });
    await extras.getByText("4,8", { exact: true }).waitFor();
    const actions = p.locator(".seat-actions");
    await actions.scrollIntoViewIfNeeded();
    const layout = () =>
      p
        .locator(
          ".boarding-pass, .seat-actions, .seat-actions button, .ticket-extras",
        )
        .evaluateAll((nodes) =>
          nodes.map((el) => el.getBoundingClientRect().toJSON()),
        );
    for (const name of ["Отменить", "Меня не посадили"]) {
      const button = actions.getByRole("button", { name, exact: true });
      await p.mouse.move(1, 1);
      const before = await layout();
      await button.hover();
      assert.equal(
        await button.evaluate((el) => getComputedStyle(el).textDecorationLine),
        "underline",
      );
      assert.deepEqual(await layout(), before, name);
      await p.mouse.move(1, 1);
      assert.deepEqual(await layout(), before, name);
    }
    for (const width of [320, 390, 1280]) {
      await p.setViewportSize({ width, height: 760 });
      const driver = extras.getByRole("button", { name: /Водитель/ });
      await driver.getByText("4,8", { exact: true }).waitFor();
      assert.equal(
        await extras.locator(".add-leg").getAttribute("href"),
        "/app?linked=test",
      );
      assert(
        await extras.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      if (output && engine === chromium)
        await extras.screenshot({
          path: output + "/ticket-extra-" + width + ".png",
        });
      await driver.tap();
      await dialog.getByText("Артём", { exact: true }).waitFor();
      await p.touchscreen.tap(4, 4);
      await dialog.waitFor({ state: "hidden" });
      assert(await driver.evaluate((el) => el === document.activeElement));
      const history = extras.getByRole("button", { name: /История изменений/ });
      await history.press("Enter");
      await dialog.getByText("Бронь создана").waitFor();
      assert.match(await dialog.locator("li").first().innerText(), /10:10/);
      if (output && engine === chromium && width === 390)
        await p.screenshot({ path: output + "/ticket-events.png" });
      await p.keyboard.press("Escape");
      assert(await history.evaluate((el) => el === document.activeElement));
    }
    await save("single");
    const [file] = await Promise.all([
      p.waitForEvent("download"),
      p.getByRole("button", { name: "Сохранить в календарь" }).click(),
    ]);
    assert.equal(file.suggestedFilename(), "MARSHRUT.ics");
    const event = await readFile(await file.path(), "utf8");
    assert.match(event, /DTSTART:20310103T053000Z/);
    assert(!event.includes(person.code) && !event.includes(order.code));
    await p.getByRole("button", { name: "Печать" }).click();
    assert(await p.evaluate(() => window.printCalled));
    await p.emulateMedia({ media: "print" });
    assert(await p.locator(".ticket-tools").isHidden());
    assert(await p.locator(".ticket-actions").isHidden());
    if (engine === chromium && output)
      await p.pdf({ path: output + "/pass-print.pdf", format: "A4" });
    await p.emulateMedia({ media: "screen" });
    await view(320, 568, "single");
    await view(1280, 850, "single");
    order = {
      ...booking,
      trip: { ...trip, delay: 660 },
      people: [
        { ...person, ticket: "Т-8D39E5", paid: true },
        {
          ...person,
          seat: 13,
          id: 2,
          code: "33F45A",
          active: false,
          cancelled: true,
        },
      ],
    };
    await p.reload();
    await view(390, 844, "group");
    await p.getByText("Билет перевозчика · Т-8D39E5").waitFor();
    assert.equal(await p.locator(".ticket-stub svg[role=img]").count(), 1);
    assert.equal(await p.locator(".arrival-day").textContent(), "4 января");
    await save("group");
    const back = new URL(
      await p
        .getByRole("link", { name: "Найти обратный рейс" })
        .getAttribute("href"),
      base,
    ).searchParams;
    assert.equal(back.get("date"), "2031-01-04");
    assert.equal(back.get("from"), "Кизляр");
    assert.equal(Number(back.get("after")), Date.parse("2031-01-03T21:20:00Z"));
    order = {
      ...booking,
      people: [{ ...person, returning: true, ticket: "Т-8D39E5" }],
    };
    await p.reload();
    await p.locator(".ticket-stub").first().waitFor();
    assert.match(await p.locator(".pass-total strong").innerText(), /^0\s*₽$/);
    assert.equal(await p.locator(".ticket-stub svg[role=img]").count(), 0);
    assert(
      await p.getByRole("button", { name: "Сохранить в календарь" }).isHidden(),
    );
    order = {
      ...booking,
      status: "cancelled",
      total: 0,
      people: [{ ...person, cancelled: true, active: false }],
    };
    await p.reload();
    await view(320, 568, "cancel");
    assert.equal(await p.locator(".ticket-stub svg[role=img]").count(), 0);
    const attend = p.getByRole("button", { name: "Да, поеду" });
    assert(await attend.isHidden());
    order = { ...booking, people: [{ ...person, attendance: "later" }] };
    await p.reload();
    await p.getByText(/За сутки до посадки/).waitFor();
    assert(await attend.isHidden());
    order = { ...booking, people: [{ ...person, coming: true }] };
    await p.reload();
    await p.getByText("Поездка подтверждена", { exact: true }).waitFor();
    assert(await attend.isHidden());
    order = { ...booking, people: [{ ...person, attendance: "ask" }] };
    await p.reload();
    await attend.waitFor();
    await view(320, 640, "attendance");
    await p.getByRole("button", { name: "Отменить бронь" }).waitFor();
    await p.context().setOffline(true);
    await p.getByText(/Вы смотрите сохранённые данные/).waitFor();
    assert(await extras.locator(".add-leg").isHidden());
    assert(await attend.isHidden());
    assert(
      await p.getByRole("button", { name: "Отменить", exact: true }).isHidden(),
    );
    assert.equal(await p.locator(".ticket-stub svg[role=img]").count(), 1);
    const cached = (expected) =>
      p.waitForFunction(async (expected) => {
        const db = await new Promise((resolve) => {
          const req = indexedDB.open("marshrut");
          req.onsuccess = () => resolve(req.result);
        });
        const transaction = db.transaction("local");
        const req = transaction.objectStore("local").get("orderstest");
        db.close();
        return new Promise((resolve) => {
          req.onsuccess = () => resolve(!!req.result === expected);
        });
      }, expected);
    await cached(true);
    await p.route("**/api/v1/orders/test", (r) =>
      r.fulfill({ status: 403, json: { error: "Доступ отозван" } }),
    );
    await p.context().setOffline(false);
    await p
      .getByText(/Не удалось загрузить данные/)
      .first()
      .waitFor();
    await cached(false);
    assert(await p.locator(".ticket-stub").first().isHidden());
    console.log(engine.name(), "ticket, PDF, print styles and cancellation OK");
  } finally {
    await b.close();
  }
}
