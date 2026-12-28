// All accounts, trips and publications stay inside the test browser.
import { chromium, webkit, firefox } from "playwright";
import assert from "node:assert/strict";
import { acceptDecision } from "./decide.mjs";
const base = process.env.MR_BASE || "http://localhost:5174";
const out = process.env.MR_LOCAL;
const root = base + "/app/driver/cab/";
const me = {
  id: 3,
  name: "Артём",
  roles: [{ role: "driver", carrier_id: 1, carrier__name: "Северный берег" }],
};
const vehicles = [
  "Стандарт · М100РТ",
  "Компакт · М101РТ",
  "Стандарт · М100РТ",
].map((name, i) => ({
  id: i + 1,
  spec: {
    name,
    count: 3,
    quota: [1, 2],
    rows: [[1, 2, -1, 3]],
    mass: 40000,
    units: 4,
    bagPrice: 15000,
  },
}));
const stops = ["Астрахань", "Кизляр", "Махачкала"].map((city, i) => ({
  id: i + 1,
  detail: {
    city,
    address: [
      "Вокзальная площадь, 1",
      "Привокзальная площадь, 2",
      "Проспект Петра Первого, 44",
    ][i],
    zone: i ? "Europe/Moscow" : "Europe/Astrakhan",
  },
}));
const trip = {
  id: 4,
  day: "2031-01-15",
  phase: "ready",
  company: 1,
  vehicleId: 3,
  driverId: 3,
  delay: 0,
  bus: vehicles[2].spec,
  fares: { "0-1": 145000 },
  stops: stops.slice(0, 2).map((v, i) => ({
    ...v.detail,
    id: v.id,
    at: "2031-01-15T" + (i ? "13:20:00+03:00" : "09:30:00+04:00"),
  })),
};
for (const engine of [chromium, webkit, firefox]) {
  const browser = await engine.launch();
  const p = await browser.newPage({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
    locale: "ru-RU",
  });
  const errors = [],
    writes = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(6000);
  let editor = true;
  const patterns = [];
  try {
    await p.clock.setFixedTime(new Date("2031-01-15T03:00:00Z"));
    await p.route("**/api/v1/**", (r) => {
      const req = r.request(),
        path = new URL(req.url()).pathname.split("/").at(-1);
      if (req.method() === "POST") {
        const body = req.postDataJSON();
        writes.push({ path, body });
        if (path === "publish")
          patterns.push({
            id: 6,
            spec: body.spec,
            paused: false,
            revision: "original",
          });
        if (path === "pause") patterns[0].paused = body.paused;
        return r.fulfill({ json: { count: 6 } });
      }
      return r.fulfill({
        json:
          path === "me"
            ? me
            : path === "driver"
              ? [trip]
              : {
                  editor,
                  vehicles,
                  stops,
                  patterns,
                  p: { ready: true },
                  alerts: [],
                  trips: [trip],
                },
      });
    });
    const button = (name) => p.getByRole("button", { name, exact: true });
    const click = (name) => button(name).click();
    const shot = async (name) => {
      await p.evaluate(() => document.fonts.ready);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        name,
      );
      if (out && engine === chromium) {
        const viewport = p.viewportSize();
        const height = await p.evaluate(
          () => document.documentElement.scrollHeight,
        );
        await p.setViewportSize({ ...viewport, height });
        await p.screenshot({
          path: out + "/driver-" + name + ".png",
          fullPage: true,
        });
        await p.setViewportSize(viewport);
      }
    };
    for (const width of [320, 390, 820, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      await p.goto(root + "garage");
      await p.locator(".fleet-card").first().waitFor();
      assert.equal(await p.locator(".fleet-card").count(), 2);
      await shot("fleet" + width);
      await p.getByLabel("Найти машину").fill("м101");
      assert.equal(await p.locator(".fleet-card").count(), 1);
      await p.locator(".work-tabs").getByText("График").click();
      await p.locator(".plan-ride").waitFor();
      await shot("calendar" + width);
      await click("Следующий месяц");
      assert.equal(await p.locator(".plan-ride").count(), 0);
      await click("Сегодня");
      await p.locator(".plan-ride").waitFor();
    }
    await p.setViewportSize({ width: 390, height: 844 });
    await click("Повторить");
    await click("К тарифам");
    await click("К датам");
    assert.equal(
      await p.getByLabel("Дата", { exact: true }).inputValue(),
      "2031-01-16",
    );
    await click("К графику");
    await click("Удалить черновик выезда");
    await acceptDecision(p);
    await p.goto(root + "garage");
    await click("Версия № 3");
    await p
      .getByRole("dialog")
      .getByText(/М100РТ · № 1/)
      .click();
    await p.getByText("В график", { exact: true }).first().click();
    await p
      .locator(".plan-vehicle")
      .getByText(/Версия № 1/)
      .waitFor();
    await shot("route");
    await click("Добавить остановку");
    await click("В конец");
    await p
      .getByRole("dialog")
      .getByRole("button", { name: /Махачкала/ })
      .click();
    await p.getByRole("button", { name: /Остановка 3 · Махачкала/ }).waitFor();
    await click("Убрать остановку 3");
    await acceptDecision(p);
    await click("Добавить остановку");
    await p
      .getByRole("dialog")
      .getByRole("button", { name: /Махачкала/ })
      .click();
    const clocks = p.getByLabel("Местное время", { exact: true });
    await clocks.nth(1).fill("08:00");
    assert(await button("К тарифам").isDisabled());
    await clocks.nth(1).fill("11:30");
    await click("К тарифам");
    await shot("prices");
    assert.equal(
      await p.locator(".plan-price input").nth(1).inputValue(),
      "1450",
    );
    await p.locator(".plan-price input").first().fill("700");
    await click("К датам");
    await p.getByLabel("Дата", { exact: true }).fill("2031-01-15");
    await p.getByText(/у вас уже есть рейс/).waitFor();
    assert(await button("Опубликовать в демо").isDisabled());
    await p.getByLabel("Дата", { exact: true }).fill("2031-01-16");
    await click("Ежедневно");
    await p.getByLabel("Пропустить дату").fill("2031-01-18");
    await click("Пропустить");
    await shot("dates");
    await p.reload();
    await p
      .getByRole("button", { name: /Продолжить настройку выезда/ })
      .click();
    await button("Вернуть 2031-01-18").waitFor();
    await click("Опубликовать в демо");
    await p.keyboard.press("Escape");
    assert.equal(writes.length, 0);
    await click("Опубликовать в демо");
    await acceptDecision(p);
    await p.getByText(/Создано выездов/).waitFor();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].body.spec.vehicle, 1);
    assert.deepEqual(writes[0].body.spec.except, ["2031-01-18"]);
    assert.deepEqual(writes[0].body.spec.fares, {
      "0-2": 145000,
      "0-1": 70000,
    });
    await click("Повторы");
    await shot("patterns");
    await click("Пауза");
    await acceptDecision(p);
    await button("Возобновить").waitFor();
    assert.deepEqual(writes.at(-1).body, {
      id: 6,
      carrier: 1,
      paused: true,
      revision: "original",
    });
    await click("Возобновить");
    await acceptDecision(p);
    await button("Пауза").waitFor();
    assert.equal(writes.at(-1).body.paused, false);
    await click("Изменить");
    await click("К тарифам");
    await click("К датам");
    await click("Один раз");
    assert(await button("Обновить шаблон").isDisabled());
    await click("Сделать копию");
    assert(await button("Опубликовать в демо").isEnabled());
    await p.clock.setFixedTime(new Date("2031-01-15T08:00:00Z"));
    await p.getByLabel("Дата", { exact: true }).fill("2031-01-15");
    assert(await button("Опубликовать в демо").isDisabled());
    await click("Ежедневно");
    await p.getByText(/Сегодняшняя дата пропущена/).waitFor();
    assert(await button("Опубликовать в демо").isEnabled());
    await p.evaluate(() => {
      sessionStorage.setItem("timetable:3:1", "{");
      sessionStorage.setItem("garage:1:3", "{");
    });
    await p.goto(root + "garage");
    await p.locator(".fleet-card").first().waitFor();
    await p.goto(root + "schedule");
    await button("Новый выезд").waitFor();
    await p.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("timetable:"))
          throw new DOMException("Full", "QuotaExceededError");
        return write.call(this, key, value);
      };
    });
    await click("Новый выезд");
    await p.getByText(/Черновик доступен только/).waitFor();
    await click("К тарифам");
    editor = false;
    await p.goto(root + "schedule");
    await p.locator(".plan-ride").waitFor();
    assert.equal(await button("Новый выезд").count(), 0);
    assert.equal(await button("Повторить").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      "fleet versions, calendar, route, fares, conflicts, draft, recurrence, permissions OK",
    );
  } catch (e) {
    console.error(errors, (await p.locator("body").innerText()).slice(-560));
    throw e;
  } finally {
    await browser.close();
  }
}
