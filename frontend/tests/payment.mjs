// Run against a local build. The order and every API response are fixtures.
import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";
import { acceptDecision } from "./decide.mjs";
const base = process.env.MR_BASE || "http://127.0.0.1:5187";
const output = process.env.MR_LOCAL;
function fixture() {
  return {
    id: 53,
    owner: true,
    a: 0,
    b: 1,
    first: 11,
    status: "hold",
    total: 145000,
    history: [],
    created: "2027-01-01T10:00:00Z",
    trip: {
      phase: "ready",
      delay: 0,
      carrier: "Северный берег",
      driver: "Пример",
      contact: "+7 000 00 00",
      bus: { name: "Стандарт" },
      stops: [
        {
          city: "Астрахань",
          address: "Вокзальная площадь, 1",
          at: "2027-01-02T05:30:00Z",
          zone: "Europe/Astrakhan",
        },
        {
          city: "Кизляр",
          address: "Вокзал",
          at: "2027-01-02T11:00:00Z",
          zone: "Europe/Moscow",
        },
      ],
    },
    people: [
      { id: 11, name: "Руслан Примеров", seat: 1, fare: 145000, active: true },
    ],
    checkout: {
      ready: true,
      paid: false,
      canPay: true,
      mode: "local",
      price: 145000,
      status: "",
      quotes: [],
      refunds: [],
    },
  };
}
for (const engine of [chromium, webkit, firefox]) {
  const browser = await engine.launch();
  try {
    const p = await browser.newPage({
      serviceWorkers: "block",
      viewport: { width: 438, height: 880 },
      reducedMotion: "no-preference",
    });
    p.setDefaultTimeout(6000);
    const errors = [],
      writes = [];
    let o, expires;
    const reset = () => {
      o = fixture();
      expires = Date.now() + 586000;
    };
    reset();
    p.on("pageerror", (err) => {
      errors.push(err.message);
      console.error(err.message);
    });
    await p.route("**/api/v1/**", async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname.split("/v1/")[1];
      const send = (json) => route.fulfill({ json });
      if (req.method() === "POST") {
        const body = req.postDataJSON();
        writes.push({ path, body });
        if (path === "orders/53/cancel") o.status = "cancelled";
        else if (path === "orders/53/payments") {
          if (body.decline) o.checkout.status = "failed";
          else o.checkout.status = "capture";
        } else errors.push(path);
        return send({});
      }
      if (path === "me")
        return send({ id: 14, name: "Руслан", roles: [], prefs: {} });
      if (path === "orders/53")
        return send({
          ...o,
          expires: new Date(expires),
          checkout: { ...o.checkout, now: new Date() },
        });
      if (path === "orders") return send([]);
      return send({ items: [], reviews: [] });
    });
    const main = p.locator(".payment-page"),
      pay = main.getByRole("button", { name: /^Оплатить / }),
      timer = main.getByRole("timer");
    const open = async () => {
      await p.goto(base + "/app/orders/53");
      await main.waitFor();
      await p.evaluate(() => document.fonts.ready);
    };
    const shot = async (label) => {
      if (output && engine === chromium) {
        await p.waitForTimeout(380);
        await p.screenshot({
          path: output + "/pay-" + label + ".png",
          fullPage: label !== "long",
        });
      }
    };
    const fits = async (width) => {
      await p.setViewportSize({ width, height: 820 });
      assert(
        await main.evaluate(
          (el) =>
            document.documentElement.scrollWidth <= innerWidth + 1 &&
            [
              ...el.querySelectorAll(
                "button,a,li,.payment-summary dd,.payment-timer,h1 span",
              ),
            ].every(
              (x) =>
                x.scrollWidth <= x.clientWidth + 1 &&
                x.getBoundingClientRect().right <= innerWidth + 1,
            ),
        ),
        engine.name() + " " + width,
      );
    };
    await open();
    await pay.waitFor();
    await timer.waitFor();
    await main.getByText("До 07:30 включительно").waitFor();
    await shot("one");
    if (engine === chromium) {
      const animation = () =>
        main
          .locator(".payment-trip")
          .evaluate((el) => getComputedStyle(el).animationName);
      assert.equal(await animation(), "payment-in");
      await pay.hover();
      await p.waitForFunction(
        () =>
          getComputedStyle(document.querySelector(".payment-main"))
            .transform === "matrix(1, 0, 0, 1, 0, -1)",
      );
      await p.mouse.down();
      await p.waitForFunction(() =>
        getComputedStyle(
          document.querySelector(".payment-main"),
        ).transform.includes("0.975"),
      );
      await p.mouse.move(1, 1);
      await p.mouse.up();
      await p.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await animation(), "none");
      await pay.hover();
      assert.equal(
        await pay.evaluate((el) => getComputedStyle(el).transform),
        "none",
      );
      await p.emulateMedia({ reducedMotion: "no-preference" });
    }
    for (const width of [320, 390, 700, 701, 820, 821, 1280]) {
      await fits(width);
      if ([320, 1280].includes(width)) await shot(width);
    }
    o.people.push({
      id: 12,
      seat: 12,
      name: "Анна Примерова",
      hand: true,
      large: 1,
      bags: 2,
      fare: 175000,
      active: true,
    });
    o.total = o.checkout.price = 320000;
    await p.setViewportSize({ width: 390, height: 850 });
    await open();
    await shot("two");
    await fits(320);
    await shot("two320");

    assert.equal(await main.locator("li").count(), 2);
    await main.getByText(/до 20 кг/).waitFor();
    await pay.getByText(/3\s200 ₽/).waitFor();
    await main.getByText(/1\s750 ₽/).waitFor();
    await main.getByRole("button", { name: "Отменить заказ" }).click();
    await p
      .getByRole("dialog")
      .getByText(/Места № 1, 12/)
      .waitFor();
    await p.keyboard.press("Escape");
    assert.equal(writes.length, 0);
    await main.getByRole("button", { name: "Проверить отказ банка" }).click();
    await main.getByText(/Оплата не прошла/).waitFor();
    assert.deepEqual(writes[0], {
      path: "orders/53/payments",
      body: { amount: 320000, decline: true },
    });
    await shot("retry");
    await pay.evaluate((el) => {
      el.click();
      el.click();
    });
    await main.getByText("Проверяем оплату").waitFor();
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[1].body, { amount: 320000, decline: false });
    assert.equal(await main.getByRole("button").count(), 0);
    o.status = "waiting";
    o.checkout.status = "waiting";
    await open();
    await main.getByText(/Ждём ответ устройства/).waitFor();
    assert.equal(await timer.count(), 0);
    o.status = "confirmed";
    o.checkout.paid = true;
    o.code = "BOOKING";
    for (const seat of o.people) {
      seat.paid = true;
      seat.code = "ABC" + seat.id;
    }
    await p.locator(".stub-qr").first().waitFor();
    assert.equal(await p.locator(".stub-qr").count(), 2);

    reset();
    o.trip.stops[0].at = "2027-01-01T20:30:00Z";
    o.trip.delay = 5;
    o.trip.stops[0].city = "Петропавловск-Камчатский";
    o.trip.stops[1].city = "Ростов-на-Дону";
    o.trip.stops[0].address =
      "Остановка у центрального входа в автовокзал, платформа 21";
    o.trip.carrier = "Транспортная компания Северный берег";
    o.people = Array.from({ length: 16 }, (_, i) => ({
      ...o.people[0],
      seat: i + 1,
      id: 11 + i,
      name: i ? "Примерова Александра Александровна" : "О".repeat(60),
    }));
    o.checkout.price = o.total = 145000 * 16;
    await open();
    await main.getByText(/До 22:35 1 января включительно/).waitFor();
    assert.equal(await main.locator("li").count(), 16);
    for (const w of [320, 390, 701, 1280]) {
      await fits(w);
      if (w === 320) await shot("long");
    }
    reset();
    o.trip.delay = 61;
    await open();
    await main.getByText(/100%/).waitFor();
    await main.getByRole("button", { name: "Отменить заказ" }).click();
    await acceptDecision(p, "Снять удержание");
    await main.getByText("Заказ отменён").waitFor();
    assert.equal(await main.getByRole("button").count(), 0);

    reset();
    o.checkout.mode = "yookassa";
    o.checkout.status = "open";
    o.checkout.link = base + "/gateway";
    o.checkout.attempt = "mock";
    await p.evaluate(() => {
      sessionStorage.mrGateway = "mock";
    });
    await open();
    await main.getByRole("link", { name: "Продолжить оплату" }).waitFor();
    assert.equal(await pay.count(), 0);
    o.checkout.status = "unknown";
    o.checkout.link = null;
    await open();
    await main.getByText("Проверяем оплату").waitFor();
    assert.equal(await main.getByRole("button").count(), 0);
    o.status = "expired";
    o.checkout.status = "reversed";
    o.checkout.refunds = [{ id: 21, status: "done", amount: 145000 }];
    await open();
    await main.getByText(/Билеты не выданы/).waitFor();
    await main.getByText(/Возвращено/).waitFor();
    assert.equal(await pay.count(), 0);
    reset();
    o.checkout.paused = true;
    o.checkout.canPay = false;
    await open();
    await main.getByText("Онлайн-продажи приостановлены").waitFor();
    assert.equal(await pay.count(), 0);
    o.checkout.paused = false;
    await open();
    await main.getByText("Тестовый магазин не подключён").waitFor();
    assert.equal(await pay.count(), 0);
    reset();
    expires = Date.now() + 2500;
    await open();
    await timer.waitFor();
    await main.getByText("Срок оформления истёк").waitFor();
    assert.equal(await main.getByRole("button").count(), 0);
    reset();
    await open();
    await p.context().setOffline(true);
    await main.getByText(/Нет связи/).waitFor();
    assert.equal(await main.getByRole("button").count(), 0);
    await p.context().setOffline(false);
    await pay.waitFor();
    await main.getByRole("link", { name: "Мои поездки" }).click();
    await p.waitForURL("**/app/orders");
    assert.deepEqual(errors, []);
    console.log(engine.name(), "payment OK");
  } finally {
    await browser.close();
  }
}
