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
      if (output)
        await p.screenshot({
          path: output + "/orders-" + engine.name() + width + name + ".png",
        });
    };
    for (const width of [320, 390, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      await p.goto(base + "/app/orders");
      const first = p.locator(".journey.featured");
      assert.equal(await first.getAttribute("href"), "/app/orders/1");
      assert.equal(
        await p.locator(".reply-link").getAttribute("href"),
        "/app/orders/3#replacement",
      );
      assert.match(await p.locator(".journey").last().innerText(), /12, 14/);
      await view(width, "active");
      await p.getByRole("link", { name: /^История/ }).click();
      await p.locator(".past-trip").first().waitFor();
      assert.equal(await p.locator(".past-trip").count(), 3);
      assert.equal(
        await p.locator(".past-trip").first().getAttribute("href"),
        "/app/orders/2",
      );
      await view(width, "past");
      await p.locator(".past-trip").first().click();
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
