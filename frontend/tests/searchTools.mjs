import { chromium, webkit, firefox } from "playwright";
import assert from "node:assert/strict";
const base = process.env.MR_BASE || "http://localhost:5174";
const output = process.env.MR_LOCAL;
const first = "2030-12-28";
const nearest = ["2030-12-29", "2030-12-30", "2030-12-31", "2031-01-01"];
const trip = (day, id, price, hour) => ({
  id,
  price,
  a: 0,
  b: 1,
  driver: "Артём",
  reviews: [],
  carrier: "Северный берег",
  bus: {
    name: "Стандарт",
    rows: [
      [1, 2, -1, 3],
      [4, 5, -1, 6],
    ],
  },
  taken: id === 1 ? { 2: "taken", 5: "taken" } : {},
  phase: "ready",
  delay: 0,
  free: 4,
  stops: [
    {
      city: "Астрахань",
      address: id === 1 ? "Вокзальная площадь, 1" : "Центральный автовокзал",
      zone: "Europe/Astrakhan",
      at: day + "T" + hour + ":00:00+04:00",
    },
    {
      city: "Кизляр",
      zone: "Europe/Moscow",
      address: "Привокзальная площадь, 2",
      at: day + "T20:00:00+03:00",
    },
  ],
});
for (const engine of [chromium, webkit, firefox]) {
  const b = await engine.launch();
  try {
    const p = await b.newPage({ serviceWorkers: "block", hasTouch: true });
    await p.clock.setFixedTime(new Date(first + "T10:00:00Z"));
    p.setDefaultTimeout(5000);
    let alternatives = nearest;
    await p.route("**/api/v1/**", (r) => {
      const url = new URL(r.request().url()),
        day = url.searchParams.get("date");
      return r.fulfill({
        json: day
          ? day === first
            ? { items: [], nearest: alternatives }
            : {
                items: [trip(day, 1, 145000, "09"), trip(day, 2, 170000, "16")],
                nearest: [],
              }
          : url.pathname.endsWith("/cities")
            ? ["Астрахань", "Кизляр"]
            : {},
      });
    });
    const toolbar = p.locator(".open-filters");
    const modal = p.getByRole("dialog");
    const submit = () =>
      modal.getByRole("button", { name: "Применить" }).click();
    const price = modal.getByLabel("Цена за место до");
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [1280, 800],
    ]) {
      await p.setViewportSize({ width, height });
      const capture = async (name) => {
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
        if (output)
          await p.screenshot({
            path: output + "/calendar-" + engine.name() + width + name + ".png",
            fullPage: name !== "filters",
          });
      };
      await p.goto(base + "/app?date=" + first + "&count=2");
      const dates = p.locator(".available-days button");
      await dates.first().waitFor();
      await p.evaluate(() => document.fonts.ready);
      assert.equal(await dates.count(), 4);
      const choices = p.getByRole("group", { name: "Выберите другую дату" });
      assert.equal(
        await choices
          .getByRole("button", { name: /^Показать рейсы на/ })
          .count(),
        4,
      );
      const message = await p
        .getByText("На 28 декабря рейсов нет")
        .boundingBox();
      assert(message.y + message.height <= (await choices.boundingBox()).y);
      const boxes = await dates.evaluateAll((buttons) =>
        buttons.map((b) => b.getBoundingClientRect().toJSON()),
      );
      assert(boxes.every((r) => r.height >= 44 && r.width >= 44));
      assert.equal(boxes[0].y === boxes[2].y, width >= 1000);
      assert(
        await choices
          .locator("strong, span")
          .evaluateAll((labels) =>
            labels.every(
              (el) =>
                el.offsetHeight <=
                Math.ceil(parseFloat(getComputedStyle(el).lineHeight)),
            ),
          ),
      );
      await capture("empty");
      if (width === 320) await dates.last().tap();
      else if (width === 1280) await dates.last().press("Enter");
      else await dates.last().click();
      await p.locator(".trip-link").first().waitFor();
      assert.equal(
        await p.getByLabel("Дата отправления").inputValue(),
        nearest.at(-1),
      );
      assert.equal(
        await p.locator(".quick-days [aria-pressed=true] strong").innerText(),
        "1",
      );
      const before = await toolbar.boundingBox();
      await toolbar.click();
      await price.fill("1");
      await modal.getByText("Нет подходящих рейсов").waitFor();
      await p.keyboard.press("Escape");
      assert.equal(await p.locator(".trip-link").count(), 2);
      await toolbar.click();
      assert.equal(await price.inputValue(), "");
      await modal.getByLabel("Только места рядом").check();
      await modal.getByText(/1 рейс на/).waitFor();
      await capture("filters");
      await submit();
      await p.locator(".active-filters button").waitFor();
      assert.equal(await p.locator(".trip-link").count(), 1);
      const after = await toolbar.boundingBox();
      assert(
        Math.abs(before.x - after.x) < 1 && Math.abs(before.y - after.y) < 1,
      );
      await toolbar.click();
      await price.fill("1000");
      await submit();
      await p.getByText("Нет рейсов по этим фильтрам").waitFor();
      await capture("filtered");
      await p.getByRole("button", { name: "Сбросить фильтры" }).click();
      assert.equal(await p.locator(".trip-link").count(), 2);
      await toolbar.click();
      await modal.getByLabel("Отправление не раньше").fill("10:30");
      await modal
        .getByLabel("Место посадки")
        .selectOption("Центральный автовокзал");
      await submit();
      assert.equal(await p.locator(".trip-link").count(), 1);
      await p
        .getByRole("button", { name: /Убрать фильтр/ })
        .first()
        .click();
      await toolbar.click();
      await modal.getByText("Сбросить", { exact: true }).click();
      await submit();
      assert.equal(await p.locator(".trip-link").count(), 2);
      const arrival = Date.parse("2031-01-01T09:00:00+04:00");
      await p.goto(
        base + "/app?date=2031-01-01&zone=Europe/Astrakhan&after=" + arrival,
      );
      await p.locator(".trip-link").first().waitFor();
      assert.equal(await p.locator(".trip-link").count(), 1);
      assert.match(
        await p.locator(".return-search strong").innerText(),
        /1 января.*09:00/,
      );
      await capture("return");
      await p
        .getByRole("button", { name: "Показать все", exact: true })
        .click();
      await p.locator(".trip-link").nth(1).waitFor();
      assert(!new URL(p.url()).searchParams.has("after"));
      console.log(engine.name(), width, "calendar and filters OK");
    }
    alternatives = ["2031-09-29"];
    await p.setViewportSize({ width: 320, height: 568 });
    await p.goto(base + "/app?date=" + first);
    await p
      .getByRole("button", { name: /Показать рейсы на 29 сентября/ })
      .waitFor();
    assert.equal(await p.locator(".available-days button").count(), 1);
    alternatives = [];
    await p.reload();
    await p.getByText("Попробуйте выбрать другую дату или маршрут.").waitFor();
    assert.equal(await p.locator(".available-days").count(), 0);
  } finally {
    await b.close();
  }
}
