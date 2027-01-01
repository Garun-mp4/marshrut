// The ticket and all writes are simulated, including stale quotes and partial refunds.
import assert from "node:assert/strict";
import { chromium, webkit, firefox } from "playwright";
import { acceptDecision } from "./decide.mjs";
const base = process.env.MR_BASE || "http://localhost:5174";
function ticket(count = 1) {
  const stops = ["Астрахань", "Кизляр"].map((city, i) => ({
    city,
    address: "Вокзальная площадь, 1",
    at: new Date(Date.now() + (10 + i) * 3600000),
    zone: "Europe/Astrakhan",
  }));
  const people = Array.from({ length: count }, (_, i) => ({
    id: 11 + i,
    seat: 2 + i,
    active: true,
    paid: true,
    fare: i ? 165000 : 145000,
    code: "AB" + i,
  }));
  const quotes = people.map(({ seat, id, fare }) => ({
    id,
    seat,
    fare,
    amount: (fare * 95) / 100,
    manual: false,
  }));
  return {
    id: 53,
    owner: true,
    a: 0,
    b: 1,
    first: 11,
    status: "confirmed",
    code: "ORDER",
    created: new Date(),
    history: [],
    total: people.reduce((s, p) => s + p.fare, 0),
    trip: {
      stops,
      delay: 0,
      phase: "ready",
      bus: { name: "Стандарт" },
      carrier: "Северный берег",
      driver: "Пример",
      contact: "+7 000 00 00",
    },
    people,
    checkout: { ready: true, paid: true, quotes, refunds: [] },
  };
}
for (const engine of [chromium, webkit, firefox]) {
  const browser = await engine.launch();
  try {
    const p = await browser.newPage({
      serviceWorkers: "block",
      viewport: { width: 390, height: 844 },
      reducedMotion: "no-preference",
    });
    p.setDefaultTimeout(7500);
    let order = ticket(),
      fail = false;
    const writes = [],
      errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    await p.route("**/api/v1/**", (r) => {
      const req = r.request(),
        path = new URL(req.url()).pathname.split("/v1/")[1],
        send = (json) => r.fulfill({ json });
      if (req.method() === "POST") {
        assert.equal(path, "orders/53/refunds");
        const body = req.postDataJSON();
        writes.push(body);
        if (fail)
          return r.fulfill({
            status: 409,
            json: { error: "Условия возврата изменились." },
          });
        const c = order.checkout;
        c.refunds.push({
          id: writes.length,
          numbers: c.quotes
            .filter((q) => body.seats.includes(q.id))
            .map((q) => q.seat),
          status: body.manual ? "review" : "done",
          amount: body.amount,
        });
        c.quotes = c.quotes.filter((q) => !body.seats.includes(q.id));
        return send({ id: writes.length });
      }
      if (path === "orders/53") return send(order);
      if (path === "me")
        return send({ id: 14, name: "Руслан", roles: [], prefs: {} });
      return send({ items: [], reviews: [] });
    });
    const open = p.locator(".refund-open"),
      dialog = p.locator("dialog:has(.refund-form)"),
      submit = dialog.locator("footer button"),
      boxes = dialog.getByRole("checkbox", { name: /Место №/ }),
      total = dialog.locator(".refund-total strong");
    const load = async () => {
      await p.goto(base + "/app/orders/53");
      await p.locator(".ticket-page").waitFor();
      await p.evaluate(() => document.fonts.ready);
    };
    const show = async () => {
      await open.click();
      await dialog.waitFor();
    };
    const stableHover = async (selector) => {
      const button = dialog.locator(selector);
      await p.mouse.move(1, 1);
      await button.scrollIntoViewIfNeeded();
      const layout = () =>
        dialog.evaluate(async (el, selector) => {
          await Promise.allSettled(
            el.getAnimations({ subtree: true }).map((a) => a.finished),
          );
          return [
            el,
            el.querySelector(selector),
            el.querySelector("footer"),
          ].map((node) => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return { x, y, width, height };
          });
        }, selector);
      const before = await layout();
      await button.hover();
      assert.deepEqual(
        await layout(),
        before,
        engine.name() + " hover " + selector,
      );
      await p.mouse.move(1, 1);
      assert.deepEqual(
        await layout(),
        before,
        engine.name() + " leave " + selector,
      );
    };
    const escape = async () => {
      await p.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
    };
    const shot = async (label) => {
      if (process.env.MR_LOCAL && engine === chromium)
        await p.screenshot({
          path: process.env.MR_LOCAL + "/refund-" + label + ".png",
          animations: "disabled",
        });
    };
    const fits = async (width, height = 820) => {
      await p.setViewportSize({ width, height });
      assert(
        await dialog.evaluate(
          (el) =>
            [
              el,
              ...el.querySelectorAll(
                ".sheet-layout,.sheet-content,.refund-form,button,label,footer",
              ),
            ].every(
              (x) =>
                x.scrollWidth <= x.clientWidth + 1 &&
                x.getBoundingClientRect().right <= innerWidth + 1,
            ) &&
            el.querySelector("footer").getBoundingClientRect().bottom <=
              innerHeight + 1,
        ),
        engine.name() + " " + width,
      );
    };
    await load();
    await open.scrollIntoViewIfNeeded();
    await shot("entry");
    if (engine === chromium) {
      await open.hover();
      await p.waitForFunction(() =>
        getComputedStyle(
          document.querySelector(".refund-open > svg"),
        ).transform.includes("3, 0)"),
      );
      await p.mouse.down();
      await p.waitForFunction(() =>
        getComputedStyle(
          document.querySelector(".refund-open"),
        ).transform.includes("0.975"),
      );
      await p.mouse.move(1, 1);
      await p.mouse.up();
    }
    await show();
    assert.equal(await boxes.count(), 0);
    assert.match(await total.innerText(), /1\s377,5 ₽/);
    assert.equal(
      await dialog.evaluate((e) => getComputedStyle(e).animationName),
      "sheet-enter",
    );
    await shot("single");
    await stableHover(".refund-special");
    await fits(1280);
    await stableHover(".refund-special");
    await fits(390, 844);
    await dialog.evaluate((el) =>
      el.addEventListener("animationstart", (event) => {
        if (event.target === el && event.animationName === "sheet-exit")
          document.body.dataset.refundExit = "yes";
      }),
    );
    await escape();
    assert.equal(
      await p.locator("body").getAttribute("data-refund-exit"),
      "yes",
    );
    assert(await open.evaluate((e) => document.activeElement === e));
    await show();
    await p.mouse.click(10, 10);
    await dialog.waitFor({ state: "detached" });
    assert.equal(writes.length, 0);
    await show();
    await dialog.getByRole("button", { name: /Полный возврат/ }).click();
    assert(await submit.isDisabled());
    await dialog.getByLabel("Причина обращения").fill("Нет места");
    await submit.click();
    await acceptDecision(p, "Отправить");
    await p.getByText(/На рассмотрении ·/).waitFor();
    assert.deepEqual(writes.pop(), {
      amount: 145000,
      seats: [11],
      reason: "Нет места",
      manual: true,
      exception: true,
    });
    order = ticket(2);
    await load();
    await show();
    await stableHover(".refund-select button");
    assert(await submit.isDisabled());
    await dialog.getByText("Выбрать все").click();
    assert.match(await total.innerText(), /2\s945 ₽/);
    await dialog.getByText("Снять выбор").click();
    assert(await submit.isDisabled());
    await boxes.first().focus();
    await p.keyboard.press("Space");
    assert(await boxes.first().isChecked());
    await boxes.first().evaluate((el) => el.blur());
    await shot("group");
    for (const w of [320, 390, 700, 701, 820, 821, 1280]) await fits(w);
    await shot("wide");
    await submit.click();
    await p.locator(".decision-accept").waitFor();
    await p.keyboard.press("Escape");
    await p.locator(".decision-accept").waitFor({ state: "detached" });
    assert.equal(writes.length, 0);
    assert(await boxes.first().isChecked());
    await submit.click();
    order.checkout.quotes[0].amount = 123250;
    await p.waitForFunction(() =>
      document
        .querySelector(".refund-total strong")
        ?.textContent.includes("232,5"),
    );
    await acceptDecision(p);
    await dialog.getByText(/Условия изменились/).waitFor();
    assert.equal(writes.length, 0);
    fail = true;
    await submit.click();
    await acceptDecision(p);
    await dialog.getByText(/Условия возврата изменились/).waitFor();
    fail = false;
    await submit.click();
    await acceptDecision(p);
    await dialog.waitFor({ state: "detached" });
    assert.equal(writes.length, 2);
    assert.deepEqual(writes.pop(), {
      seats: [11],
      amount: 123250,
      manual: false,
      exception: false,
      reason: "",
    });
    await p.getByText(/Возвращено ·/).waitFor();
    await show();
    await dialog
      .locator(".refund-single")
      .getByText(/Место №\s*3/)
      .waitFor();
    await dialog.getByRole("button", { name: "Закрыть" }).click();
    await dialog.waitFor({ state: "detached" });
    order = ticket(16);
    order.checkout.quotes[0].manual = true;
    await p.emulateMedia({ reducedMotion: "reduce" });
    await load();
    await show();
    assert.equal(
      await dialog.evaluate((e) => getComputedStyle(e).animationName),
      "none",
    );
    await dialog.getByText("Выбрать все").click();
    assert(await submit.isDisabled());
    await dialog.getByLabel("Причина обращения").fill("Опоздание");
    assert(await submit.isEnabled());
    await fits(320, 568);
    await fits(844, 390);
    await escape();
    order = ticket(3);
    await load();
    await show();
    await dialog.getByText("Выбрать все").click();
    await submit.evaluate((el) => {
      el.click();
      el.click();
    });
    await acceptDecision(p);
    await dialog.waitFor({ state: "detached" });
    assert.equal(writes.length, 2);
    assert.deepEqual(writes.at(-1), {
      amount: 451250,
      seats: [11, 12, 13],
      manual: false,
      exception: false,
      reason: "",
    });
    assert.equal(await open.count(), 0);
    order = ticket();
    order.owner = false;
    order.checkout = { ready: true, paid: true };
    await load();
    await p.getByText(/Оформить возврат может покупатель/).waitFor();
    assert.equal(await open.count(), 0);
    order = ticket();
    await load();
    await show();
    await p.context().setOffline(true);
    await dialog.waitFor({ state: "detached" });
    assert.equal(await open.count(), 0);
    await p.context().setOffline(false);
    await open.waitFor();
    assert.deepEqual(errors, []);
    console.log(engine.name(), "refunds OK");
  } finally {
    await browser.close();
  }
}
