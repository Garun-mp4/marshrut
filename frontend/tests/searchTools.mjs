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
        await p.locator(".route-date[data-selected=true] small").innerText(),
        "2031",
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
      const splitSeats = p
        .locator(".trip-card")
        .filter({ hasText: "Нет мест рядом" });
      assert.match(
        await splitSeats
          .getByRole("link", { name: "Лист ожидания" })
          .getAttribute("href"),
        /count=2&together=1/,
      );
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
    // Long names must not push the swap control off the seam between the tiles.
    const from = "Петропавловск-Камчатский";
    const to = "Комсомольск-на-Амуре";
    await p.goto(
      base + "/app?" + new URLSearchParams({ from, to, date: first }),
    );
    await p.locator(".route-city").first().waitFor();
    await p.evaluate(() => document.fonts.ready);
    for (const width of [
      320, 360, 374, 375, 390, 412, 430, 600, 601, 700, 701, 760, 761, 820, 821,
      1070, 1071, 1280,
    ]) {
      await p.setViewportSize({ width, height: 800 });
      const problems = await p.locator(".route-search").evaluate((panel) => {
        const issues = [];
        const rect = (selector) =>
          panel.querySelector(selector).getBoundingClientRect();
        const same = (a, b) => Math.abs(a - b) < 1;
        const swap = rect(".route-swap"),
          route = rect(".route-cities"),
          dates = rect(".quick-days");
        const mobile = innerWidth <= 600;
        if (
          !same(
            mobile ? swap.y + swap.height / 2 : swap.x + swap.width / 2,
            mobile ? route.y + route.height / 2 : route.x + route.width / 2,
          )
        )
          issues.push("swap");
        for (const el of panel.querySelectorAll(
          "button,select,input,.route-count,.route-city strong,.route-date",
        )) {
          const box = el.getBoundingClientRect();
          if (!box.width) continue;
          if (el.scrollWidth > el.clientWidth + 1)
            issues.push("overflow " + el.tagName + " " + el.className);
          if (
            el.matches("button,select,input") &&
            (box.width < 43.95 || box.height < 43.95)
          )
            issues.push("tap " + el.className);
          if (
            el.matches(".route-city strong") &&
            box.right > swap.left &&
            box.left < swap.right &&
            box.bottom > swap.top &&
            box.top < swap.bottom
          )
            issues.push("city");
          if (
            el.matches(".quick-days > *") &&
            (!same(box.y, dates.y) || !same(box.height, dates.height))
          )
            issues.push("dates");
          if (
            mobile &&
            el.matches(".route-city,.route-count,.route-submit") &&
            (!same(box.x, dates.x) || !same(box.right, dates.right))
          )
            issues.push("edges");
        }
        if (document.documentElement.scrollWidth > innerWidth + 1)
          issues.push("page");
        return issues;
      });
      assert.deepEqual(
        problems,
        [],
        engine.name() + " " + width + " " + problems.join(", "),
      );
    }
    await p.setViewportSize({ width: 320, height: 640 });
    await p.getByRole("button", { name: "Обменять города" }).tap();
    assert.equal(new URL(p.url()).searchParams.get("from"), to);
    const origin = p.locator(".route-city").first();
    await origin.tap();
    await modal.getByLabel("Поиск города").fill("астр");
    await modal.getByRole("button", { name: "Астрахань" }).tap();
    assert.equal(new URL(p.url()).searchParams.get("from"), "Астрахань");
    await origin.press("Enter");
    await modal.waitFor();
    await p.keyboard.press("Escape");
    await p.locator(".route-city:focus").waitFor();
    await p.getByText("Завтра", { exact: true }).tap();
    await p.getByRole("button", { name: /^Завтра/, pressed: true }).waitFor();
    assert.equal(
      await p.getByLabel("Дата отправления").inputValue(),
      nearest[0],
    );
    await p.getByText("Сегодня", { exact: true }).tap();
    await p.getByRole("button", { name: /^Сегодня/, pressed: true }).waitFor();
    assert.equal(await p.getByLabel("Дата отправления").inputValue(), first);
    await p.getByLabel("Дата отправления").press("ArrowRight");
    await p.locator('.route-date input[data-typing="true"]').waitFor();
    assert(
      await p
        .locator(".quick-days button span")
        .evaluateAll((labels) =>
          labels.every(
            (el) =>
              el.offsetHeight <=
                Math.ceil(parseFloat(getComputedStyle(el).lineHeight)) &&
              el.scrollWidth <= el.clientWidth + 1,
          ),
        ),
      "Quick date labels must fit on one line during keyboard input",
    );
    await p.getByLabel("Дата отправления").fill(nearest[2]);
    assert.equal(new URL(p.url()).searchParams.get("date"), nearest[2]);
    await p.locator(".route-date[data-selected=true]").waitFor();
    await p.getByRole("button", { name: "Добавить пассажира" }).tap();
    await p
      .getByRole("button", { name: "Убрать пассажира", disabled: false })
      .waitFor();
    assert.equal(new URL(p.url()).searchParams.get("count"), "2");
    await p.getByRole("button", { name: "Убрать пассажира" }).tap();
    await p
      .getByRole("button", { name: "Убрать пассажира", disabled: true })
      .waitFor();
    await p.getByRole("combobox", { name: "Пассажиры" }).selectOption("8");
    await p
      .getByRole("button", { name: "Добавить пассажира", disabled: true })
      .waitFor();
    console.log(engine.name(), "route layout and controls OK");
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

    const night = trip(first, 7, 145000, "23");
    night.delay = 25;
    night.stops[0].city = from;
    night.stops[1].city = to;
    night.stops[1].at = "2030-12-29T02:50:00+03:00";
    night.stops[0].landmark = "Синий навес у главного входа";
    night.carrier = "Междугородная пассажирская транспортная компания";
    night.reviews = [{ score: 4 }, { score: 5 }];
    night.free = 2;
    night.bus.quota = [1, 2, 3, 4, 5];
    night.taken = { 3: "hold", 4: "taken", 5: "taken", 6: "offline" };
    const empty = { ...night, id: 8, free: 0, reviews: undefined };
    await p.route("**/api/v1/trips?*", (r) =>
      r.fulfill({
        json: {
          items: [
            night,
            {
              ...night,
              id: 9,
              free: 6,
              delay: 0,
              bus: { ...night.bus, count: 6, quota: [1, 2, 3, 4, 5, 6] },
              taken: {},
            },
          ],
          unavailable: [
            empty,
            { ...empty, id: 10, free: 1 },
            { ...empty, id: 11, error: "Рейс отменён" },
          ],
          nearest: [],
        },
      }),
    );
    await p.goto(base + "/app?date=" + first + "&count=2");
    const result = p.locator(".trip-link").first();
    await result.waitFor();
    await p.evaluate(() => document.fonts.ready);
    assert.deepEqual(
      await result.locator(".endpoint strong").allTextContents(),
      ["23:25", "03:15"],
    );
    assert.equal(
      await result.locator(".arrival-day").innerText(),
      "29 декабря",
    );
    assert.equal(
      await result.locator(".trip-duration").innerText(),
      "4 ч 50 мин",
    );
    assert.match(await result.innerText(), /Задержка 25 мин/);
    assert.match(await result.innerText(), /4,5/);
    assert.equal(
      (await result.locator(".fare-label strong").innerText()).replace(
        /\D/g,
        "",
      ),
      "2900",
    );
    assert.equal(
      await result.locator(".vacancy").getAttribute("aria-label"),
      "Свободно 2 из 6 мест",
    );
    assert.equal(
      await result
        .locator(".seat-ring circle")
        .last()
        .getAttribute("stroke-dasharray"),
      "2 6",
    );
    assert.equal(
      await p.locator(".trip-link").last().locator(".seat-ring").innerText(),
      "6",
    );
    const unavailable = p
      .getByRole("heading", { name: /Другие выезды/ })
      .locator("..")
      .locator(".trip-card");
    assert.deepEqual(
      await unavailable.locator(".trip-reason").allTextContents(),
      ["Недостаточно мест", "Рейс отменён"],
    );
    assert.match(await unavailable.first().innerText(), /Нет мест/);
    assert.equal(
      await unavailable.first().locator("circle[stroke-dasharray]").count(),
      0,
    );
    assert.equal(
      await unavailable.last().locator("a,.btn,.vacancy").count(),
      0,
    );
    assert.equal(
      await unavailable.locator('a[href^="/app/waitlist?"]').count(),
      2,
    );
    for (const width of [
      320, 360, 390, 430, 600, 680, 700, 701, 820, 821, 1024, 1280,
    ]) {
      await p.setViewportSize({ width, height: 800 });
      const ok = await p.locator(".trip-card").evaluateAll((cards) =>
        cards.every((card) => {
          const rect = (sel) => card.querySelector(sel).getBoundingClientRect();
          const arrow = rect(".direction"),
            stops = rect(".result-times");
          const centered =
            Math.abs(arrow.x + arrow.width / 2 - stops.x - stops.width / 2) <
              1 &&
            Math.abs(arrow.y + arrow.height / 2 - stops.y - stops.height / 2) <
              1;
          return (
            centered &&
            [...card.querySelectorAll(".endpoint")].every((stop) => {
              const city = stop.querySelector("b").getBoundingClientRect();
              const address = stop.lastElementChild.getBoundingClientRect();
              return city.bottom <= address.top;
            }) &&
            card.scrollWidth <= card.clientWidth + 1 &&
            [...card.querySelectorAll(".endpoint > *")].every((node) => {
              const range = document.createRange();
              range.selectNodeContents(node);
              return [...range.getClientRects()].every(
                (r) =>
                  r.right <= arrow.left ||
                  r.left >= arrow.right ||
                  r.bottom <= arrow.top ||
                  r.top >= arrow.bottom,
              );
            })
          );
        }),
      );
      assert(ok, engine.name() + " trip layout " + width);
    }
    await p.setViewportSize({ width: 320, height: 640 });
    if (output)
      await result.screenshot({
        path: output + "/night-" + engine.name() + ".png",
      });
    await unavailable
      .first()
      .getByRole("link", { name: "Лист ожидания" })
      .tap();
    await p.waitForURL(/\/app\/waitlist\?/);
    assert.deepEqual(Object.fromEntries(new URL(p.url()).searchParams), {
      trip: "8",
      pair: "0-1",
      count: "2",
      together: "0",
    });
    console.log(
      engine.name(),
      "availability, overnight arrival, arrow and waitlist OK",
    );
  } finally {
    await b.close();
  }
}
