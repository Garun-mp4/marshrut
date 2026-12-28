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
      at: "2027-01-03T05:30:00Z",
      city: "Астрахань",
      zone: "Europe/Astrakhan",
      address: "Вокзальная площадь, 1",
      landmark: "Синий навес у главного входа",
      coords: "46.363,48.056",
    },
    {
      at: "2027-01-03T10:20:00Z",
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
  history: [],
  created: trip.stops[0].at,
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
            : { name: "Артём", reviews: [] },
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
    await save("single");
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
    order = {
      ...booking,
      status: "cancelled",
      total: 0,
      people: [{ ...person, cancelled: true, active: false }],
    };
    await p.reload();
    await view(320, 568, "cancel");
    assert.equal(await p.locator(".ticket-stub svg[role=img]").count(), 0);
    assert(await p.getByRole("button", { name: "Поеду" }).isHidden());
    console.log(engine.name(), "ticket, PDF, print styles and cancellation OK");
  } finally {
    await b.close();
  }
}
