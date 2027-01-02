import { chromium, webkit, firefox } from "playwright";
import assert from "node:assert/strict";
const base = process.env.MR_BASE || "http://localhost:5174";
const output = process.env.MR_LOCAL;
const now = Date.now();
function make(id, days, status = "confirmed", extra = {}) {
  const at = new Date(now + days * 86400000);
  at.setUTCHours(5, 30, 0, 0);
  const trip = {
    phase: days < 0 ? "done" : "ready",
    delay: 0,
    carrier: "Северный берег",
    bus: { name: "Стандарт" },
    driver: "Руслан",
    contact: "+7 000 00 00",
    stops: [
      {
        at: at.toISOString(),
        city: "Астрахань",
        address: "Вокзальная площадь, 1",
        zone: "Europe/Astrakhan",
      },
      {
        at: new Date(at.getTime() + 17400000).toISOString(),
        city: "Кизляр",
        address: "Привокзальная площадь, 2",
        zone: "Europe/Moscow",
      },
    ],
  };
  const seat = {
    id: 1,
    seat: 12,
    active: status === "confirmed",
    cancelled: status === "cancelled",
    fare: 145000,
    code: "119ACB",
    ...extra,
  };
  return {
    id,
    status,
    trip,
    a: 0,
    b: 1,
    people: [seat],
    code: "B458F" + id,
    created: at.toISOString(),
    total: seat.active ? 145000 : 0,
    history: [],
  };
}
const group = make(3, 4);
group.people.push(
  { ...group.people[0], seat: 14, id: 2 },
  { ...group.people[0], seat: 15, id: 3, cancelled: true, active: false },
);
group.total = 290000;
group.people[0].needsReply = true;
group.people[0].mine = true;
group.people[0].offer = { decision: "pending", new: 7 };
group.trip.delay = 30;
const orders = [
  group,
  make(4, -8, "cancelled"),
  make(2, -2),
  make(1, 1, "confirmed", { ticket: "Т-123456" }),
  make(5, -46),
];
for (const engine of [chromium, webkit, firefox]) {
  const b = await engine.launch();
  try {
    const p = await b.newPage({ serviceWorkers: "block", hasTouch: true });
    let list = orders;
    await p.route("**/api/v1/**", (r) => {
      const url = new URL(r.request().url());
      return r.fulfill({
        json: url.pathname.endsWith("/me")
          ? { id: 14, name: "Руслан" }
          : url.pathname.endsWith("/orders")
            ? list
            : url.pathname.includes("/orders/")
              ? orders.find(
                  (o) => String(o.id) === url.pathname.split("/").pop(),
                )
              : { reviews: [] },
      });
    });
    p.setDefaultTimeout(5000);
    const view = async (width, name) => {
      await p.evaluate(() => document.fonts.ready);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      const cards = p.locator(".trip-pass");
      assert((await cards.count()) > 0);
      for (const card of await cards.all()) {
        const body = await card.locator(".trip-pass-body").boundingBox();
        const stub = await card.locator(".trip-stub").boundingBox();
        assert(
          width <= 600
            ? stub.y >= body.y + body.height - 1
            : stub.x >= body.x + body.width - 1,
        );
        assert(
          await card.evaluate((el) => {
            const box = el.getBoundingClientRect();
            return [...el.querySelectorAll("*")].every((child) => {
              if (getComputedStyle(child).display === "contents") return true;
              const rect = child.getBoundingClientRect();
              return (
                rect.left >= box.left - 1 &&
                rect.right <= box.right + 1 &&
                rect.top >= box.top - 1 &&
                rect.bottom <= box.bottom + 1
              );
            });
          }),
          "All ticket details must fit inside the card",
        );
      }
      if (output)
        await p.screenshot({
          path: output + "/orders-" + engine.name() + width + name + ".png",
          animations: "disabled",
        });
    };
    for (const width of [320, 390, 600, 601, 700, 701, 820, 821, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      await p.goto(base + "/app/orders");
      const first = p.locator(".journey.featured");
      assert.equal(await first.getAttribute("href"), "/app/orders/1");
      assert.equal(
        await first.locator(".trip-stub-code b").innerText(),
        "B458F1",
      );
      assert.match(await first.innerText(), /Открыть билет/);
      assert.match(await first.innerText(), /4 ч 50 мин/);
      assert.deepEqual(
        await first.locator(".endpoint strong").allTextContents(),
        ["09:30", "13:20"],
      );
      const fare = first.locator(".trip-pass-fare");
      assert.match(await fare.innerText(), /1\s450\s₽/);
      await p.evaluate(() => document.fonts.ready);
      const price = await fare.boundingBox();
      const action = await first.locator(".trip-stub-action").boundingBox();
      const meta = await first.locator(".trip-pass-meta").boundingBox();
      const seat = await first.locator(".trip-pass-meta span").boundingBox();
      const departure = await first.locator(".endpoint").first().boundingBox();
      assert(
        Math.abs(seat.x - departure.x) < 1,
        "Left-align the seat and departure",
      );
      assert(
        action.height >= 44 && action.height < 50,
        "Single-line ticket action",
      );
      assert(price.y + price.height <= action.y);
      assert(
        width <= 600
          ? price.x >= meta.x + meta.width - 1 &&
              price.y < meta.y + meta.height &&
              price.y + price.height > meta.y
          : price.x >= action.x &&
              price.x + price.width <= action.x + action.width,
      );
      assert.equal(
        await p.locator(".reply-link").getAttribute("href"),
        "/app/orders/3#replacement",
      );
      const delayed = await p.locator(".journey").last().innerText();
      assert.match(delayed, /12, 14/);
      assert.doesNotMatch(delayed, /14, 15/);
      assert.match(delayed, /Задержка 30 мин/);
      assert.match(delayed, /Открыть бронь/);
      await view(width, "active");
      if (width === 390) {
        await first.locator(".trip-stub").tap();
        await p.locator(".ticket-tools h1 a").click();
        await first.waitFor();
      }
      if (width === 1280) {
        await first.focus();
        await p.keyboard.press("Enter");
        await p.locator(".ticket-tools h1 a").click();
        await first.waitFor();
      }
      await p.getByRole("link", { name: /^История/ }).click();
      await p.locator(".past-trip").first().waitFor();
      assert.equal(await p.locator(".past-trip").count(), 3);
      const cancelled = p.locator('.past-trip[href="/app/orders/4"]');
      assert.match(await cancelled.innerText(), /Отменена/);
      assert.equal(
        await cancelled.locator(".trip-stub-code b").innerText(),
        "B458F4",
      );
      assert.equal(await cancelled.locator(".trip-pass-fare").count(), 0);
      assert.equal(
        await p.locator(".past-trip").first().getAttribute("href"),
        "/app/orders/2",
      );
      await view(width, "past");
      await p.locator(".past-trip").first().locator(".trip-stub").click();
      await p.locator(".ticket-tools h1 a").click();
      await p.locator(".past-trip").first().waitFor();
    }
    await p.goto(base + "/app/orders/3");
    await p.locator(".seat-actions.reply-needed").waitFor();
    await p.goto(base + "/app/orders");
    await p.locator(".reply-link").click();
    await p.locator(".seat-actions.reply-needed:focus").waitFor();
    const overnight = make(6, 2);
    const [start, finish] = overnight.trip.stops;
    start.city = "Петропавловск-Камчатский";
    finish.at = new Date(Date.parse(start.at) + 19 * 3600000).toISOString();
    list = [overnight];
    await p.setViewportSize({ width: 320, height: 640 });
    await p.goto(base + "/app/orders");
    await p.locator(".journey .arrival-day").waitFor();
    await view(320, "overnight");
    const hold = make(7, 2, "hold");
    hold.code = "";
    list = [hold];
    await p.goto(base + "/app/orders");
    const pending = p.locator(".journey");
    assert.match(await pending.innerText(), /Удержание/);
    assert.match(await pending.innerText(), /Подробнее/);
    assert.equal(await pending.locator(".trip-stub-code").count(), 0);
    await view(320, "pending");
    list = [];
    await p.goto(base + "/app/orders");
    await p.getByText("Активных поездок нет").waitFor();
    await p.getByRole("link", { name: /^История/ }).click();
    await p.getByText("История пока пуста").waitFor();
    console.log(engine.name(), "active, history, return and empty states OK");
  } finally {
    await b.close();
  }
}
