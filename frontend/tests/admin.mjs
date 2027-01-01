import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { acceptDecision } from "./decide.mjs";

const base = process.env.MR_BASE;
assert(/^http:\/\/localhost:\d+$/.test(base));
const tabs = {
  carriers: "Перевозчики",
  places: "Справочник",
  billing: "Подписка",
  reviews: "Отзывы",
  cases: "Обращения",
  delivery: "Доставка",
  log: "Журнал",
};
const created = new Date().toISOString();
const job = { carrier_id: 1, trip_id: 4321, created, attempts: 3 };
const data = () => ({
  carriers: [
    "Северный берег",
    "Каспийский путь",
    "Волга Экспресс",
    "Астрахань — Волгоград · Междугородние перевозки",
  ].map((name, i) => ({
    name,
    id: i + 1,
    state: ["active", "active", "pending", "suspended"][i],
    slots: i + 1,
  })),
  stops: [
    {
      id: 1,
      detail: {
        city: "Астрахань",
        address: "Привокзальная площадь, 20",
        landmark: "У центрального входа",
        coords: "46.363, 48.056",
        zone: "Europe/Astrakhan",
      },
    },
    {
      id: 2,
      detail: {
        city: "Волгоград",
        address: "Улица Балонина, 11",
        coords: "48.711, 44.509",
        zone: "Europe/Moscow",
      },
    },
  ],
  catalogue:{revision:1,generation:1,draft:null,published:{
  plans:[{id:"original",version:1,name:"Основной",description:"",included:0,limit:100,level:1,features:["stats","schedule","owner","dispatch"],archive:"",base:0,extra:150000,mode:"renew",start:""}],
  featured:"",trial:{plan:"original",days:14,slots:1}}},
  invoices: [
    { id: 42, carrier_id: 1, price: 300000, slots: 2, created },
    { id: 41, carrier_id: 4, price: 600000, slots: 4, created, paid: created },
  ],
  reviews: [
    {
      id: 12,
      score: 4,
      detail: {
        text: "Удобный автобус, приехали вовремя. На остановке хотелось бы чуть больше времени.",
        reply: "Спасибо! Обсудим это с водителем.",
      },
      seat__trip_id: 196,
      seat__trip__carrier_id: 2,
      driver__name: "Иван Орлов",
    },
  ],
  caseCount: 2,
  cases: [
    {
      id: 3,
      kind: "Задержка рейса",
      detail: { reason: "Пассажиры ожидают автобус у второго входа." },
      carrier_id: 1,
      trip_id: 4321,
    },
    {
      id: 2,
      kind: "Отказ в посадке",
      detail: { reason: "Нет документа" },
      carrier_id: 4,
      trip_id: 178,
    },
  ],
  smsUsed: 137,
  errors: 1,
  failures: 1,
  jobCount: 2,
  receiptCount: 1,
  jobs: [
    { ...job, id: 3, kind: "sms", state: "failed" },
    { ...job, id: 2, kind: "ticket", state: "waiting" },
  ],
  receipts: [
    { ...job, id: 1, kind: "ticket", state: "done", receipt: "R".repeat(90) },
  ],
  eventCount: 2,
  events: [
    {
      id: 252,
      actor_id: 5,
      actor__name: "Алексей Петров",
      kind: "admin/carrier",
      at: created,
      carrier_id: 1,
      info: { reason: "Проверены документы перевозчика", state: "active" },
    },
    {
      id: 251,
      kind: "admin/moderate",
      actor_id: 5,
      actor__name: "Алексей Петров",
      at: created,
      info: { record: 12, visible: true },
    },
  ],
});
const button = (p, name) => p.getByRole("button", { name, exact: true });

// Inspect the rendered controls without activating payments or moderation.
async function feedback(p, scope) {
  const controls = scope.locator(
    "button:enabled:visible, summary:visible, a[href]:visible",
  );
  for (const control of await controls.all()) {
    const name = await control.evaluate(
      (el) => el.getAttribute("aria-label") || el.innerText,
    );
    await p.mouse.move(1, 1);
    await control.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const read = () =>
      control.evaluate(async (el) => {
        await Promise.allSettled(el.getAnimations().map((a) => a.finished));
        const { filter, color, backgroundColor, opacity } =
          getComputedStyle(el);
        return {
          appearance: [filter, color, backgroundColor],
          opacity,
          box: [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight],
        };
      });
    const idle = await read();
    await control.hover();
    const hover = await read();
    await p.mouse.down();
    const press = await read();
    await p.mouse.move(1, 1);
    await p.mouse.up();
    assert.deepEqual(hover.box, idle.box, name);
    assert.deepEqual(press.box, idle.box, name);
    assert.notDeepEqual(hover.appearance, idle.appearance, name);
    assert.notEqual(press.opacity, hover.opacity, name);
  }
}

async function layout(p, label) {
  const errors = await p.evaluate(() => {
    const bad = [
      ...document.querySelectorAll(
        ".admin button,.admin summary,.ad-tag,dialog[open],.ad-info,.ad-segments",
      ),
    ]
      .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
      .map((el) => el.className + ":" + el.textContent);
    if (document.documentElement.scrollWidth > innerWidth + 1) bad.push("page");
    return bad;
  });
  assert.deepEqual(errors, [], label);
}
for (const engine of [chromium, webkit]) {
  const b = await engine.launch();
  try {
    for (const width of [390, 320, 820, 1280]) {
      const d = data(),
        errors = [],
        writes = [];
      const p = await b.newPage({
        viewport: { width, height: 844 },
        hasTouch: width < 500,
        reducedMotion: width === 320 ? "reduce" : "no-preference",
        serviceWorkers: "block",
      });
      p.setDefaultTimeout(6000);
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("dialog", async (q) => {
        errors.push(q.message());
        await q.dismiss();
      });
      await p.route("**/api/v1/**", async (r) => {
        const path = new URL(r.request().url()).pathname.split("/v1/")[1];
        if (r.request().method() === "POST") {
          const body = r.request().postDataJSON();
          writes.push([path, body]);
          if(path==="admin/plan"){
            d.catalogue.revision++
            d.catalogue.draft=body.document
            return r.fulfill({json:{revision:d.catalogue.revision,generation:1}})
          }
          if (path === "admin/resolve") {
            d.cases[0].closed = true;
            d.cases[0].detail.resolution = body.reason;
          }
        }
        await r.fulfill({
          json:
            path === "platform"
              ? d
              : path === "me"
                ? { id: 5, admin: true, name: "Алексей", roles: [], prefs: {} }
                : {},
        });
      });
      const shot = async (label) => {
        if (process.env.MR_ADMIN_SHOTS && engine === chromium)
          await p.screenshot({
            path:
              process.env.MR_ADMIN_SHOTS +
              "/admin-" +
              width +
              "-" +
              label +
              ".png",
            fullPage: true,
          });
      };
      await p.goto(base + "/app/admin");
      const probe = width === 1280 && engine === chromium;
      const cancel = async (label) => {
        await button(p, label).click();
        await p.locator(".decision-accept").waitFor();
        await p.keyboard.press("Escape");
        await p.locator(".decision-accept").waitFor({ state: "detached" });
        assert.deepEqual(writes, []);
      };
      for (const [key, title] of Object.entries(tabs)) {
        if (key !== "carriers") {
          const menu = p.locator(".ad-menu");
          if (await menu.isVisible()) {
            if (width < 500) await menu.tap();
            else await menu.click();
            const sheet = p.locator("dialog[open]");
            await sheet.waitFor();
            assert.equal(
              await sheet.evaluate((el) => getComputedStyle(el).animationName),
              width === 320 ? "none" : "sheet-enter",
            );
          }
          if (width < 500) await button(p, title).tap();
          else await button(p, title).click();
        }
        await p.locator(".ad-head h2").filter({ hasText: title }).waitFor();
        await p.evaluate(() => document.fonts.ready);
        if (key === "places" || key === "log")
          await p.locator(".ad-expand summary").first().click();
        await shot(key);
        await layout(p, key + " " + width);
        if (probe) {
          if (key === "carriers") await feedback(p, p.locator(".ad-nav"));
          await feedback(p, p.locator(".ad-content"));
          assert.deepEqual(writes, []);
        }
        if (key === "carriers") {
          await p.locator(".ad-filter select").selectOption("pending");
          assert.equal(await p.locator(".ad-carrier").count(), 1);
          await p.locator(".ad-carrier").click();
          await shot("card");
          await layout(p, "card");
          if (probe) {
            await feedback(p, p.locator("dialog[open]"));
            for (const label of ["Проверить заявку", "Одобрить", "Отклонить"])
              await cancel(label);
          }
          await button(p, "Закрыть").click();
          await p.locator("dialog[open]").waitFor({ state: "detached" });
          if (probe) {
            for (const [status, label] of [
              ["active", "Приостановить"],
              ["suspended", "Возобновить"],
            ]) {
              await p.locator(".ad-filter select").selectOption(status);
              await p.locator(".ad-carrier").first().click();
              await cancel(label);
              await p.keyboard.press("Escape");
              await p.locator("dialog[open]").waitFor({ state: "detached" });
            }
          }
        } else if (key === "billing" || key === "places") {
          if (probe && key === "billing") await cancel("Платёж получен");
          await button(
            p,
            key === "billing" ? "Изменить тариф" : "Добавить точку",
          ).click();
          await p.locator("dialog[open] input").first().waitFor();
          await layout(p, "edit");
          if (width !== 390) {
            await p.keyboard.press("Escape");
            await p.locator("dialog[open]").waitFor({ state: "detached" });
          } else {
            const field = (name) =>
              p.locator("dialog[open] [name=" + name + "]");
            if (key === "billing") {
              await field("price").fill("0");
              await button(p, "Сохранить в черновик").click();
              await p.getByText(/Цена должна быть/).waitFor();
              await field("price").fill("1500,50");

            } else {
              await field("city").fill("Кизляр");
              await field("address").fill("Площадь");
              await field("coords").fill("91,45");
              await button(p, "Продолжить").click();
              await p.getByText(/Укажите широту/).waitFor();
              await field("coords").fill("43.845,46.714");
            }
            if(key==="billing"){
              await button(p,"Сохранить в черновик").click()
              await p.getByText("Черновик сохранён").waitFor()
            }else{
              await button(p,"Продолжить").click()
              await acceptDecision(p)
            }
            await p.locator("dialog[open]").waitFor({ state: "detached" });
            assert.equal(writes.length, 1);
            const [path, body] = writes.pop();
            if (key === "billing") {
              assert.equal(path, "admin/plan");
              assert.equal(body.action,"save");assert.equal(body.document.plans[0].extra,150050);assert.equal(d.catalogue.published.plans[0].extra,150000);
            } else {
              assert.equal(path, "admin/stop");
              assert.equal(body.city, "Кизляр");
            }
          }
        } else if (key === "reviews" && probe) {
          for (const action of await p.locator(".ad-actions button").all())
            await cancel(await action.innerText());
        } else if (key === "cases") {
          if (probe) {
            await cancel("Отказ подтверждён");
            await cancel("Отказ не подтверждён");
          }
          await button(p, "Зафиксировать решение").click();
          const input = p.locator(".decision-body textarea");
          await input.fill("   ");
          assert(await p.locator(".decision-accept").isDisabled());
          await input.fill("Пассажиров предупредили");
          await shot("resolve");
          await layout(p, "resolve");
          await acceptDecision(p);
          await p
            .getByText("Пассажиров предупредили", { exact: true })
            .waitFor();
          assert.equal(writes.length, 1);
          assert.equal(writes[0][0], "admin/resolve");
          assert.equal(writes[0][1].reason, "Пассажиров предупредили");
          writes.pop();
        } else if (key === "delivery") {
          await p.getByRole("button", { name: /^Ошибки/ }).click();
          assert.equal(await p.locator(".ad-expand").count(), 1);
          await p.getByRole("button", { name: /^Квитанции/ }).click();
          await p.locator(".ad-expand summary").click();
          await p.getByText(/RRRRR/).waitFor();
          await layout(p, "receipt");
        } else if (key === "log") {
          await p.locator(".ad-search input").fill("документы");
          assert.equal(await p.locator(".ad-expand").count(), 1);
          d.events.unshift(
            ...Array.from({ length: 159 }, (_, i) => ({
              id: 500 - i,
              at: created,
              kind: "holds",
              info: {},
            })),
          );
          d.eventCount = d.events.length;
          await button(p, "Обновить данные").click();
          await p.getByText(/Загружено событий · 161/).waitFor();
          if (probe) {
            for (const limit of [160, 320]) {
              const loaded = p.waitForResponse("**/platform?limit=" + limit);
              await button(p, "Загрузить ещё").click();
              await loaded;
            }
            await button(p, "Загрузить ещё").waitFor({ state: "detached" });
          }
          await button(p, "Очистить поиск").click();
          const page = p.getByLabel("Страница списка").first();
          await page.waitFor();
          assert.equal(await p.locator(".ad-event").count(), 80);
          await button(p, "Следующая страница").last().click();
          assert.equal(await page.inputValue(), "1");
          assert(await page.evaluate((el) => el === document.activeElement));
          await page.selectOption("2");
          assert.equal(await p.locator(".ad-event").count(), 1);
          await layout(p, "last page");
          await p.locator(".ad-search input").fill("документы");
          await p.locator(".ad-event summary").click();
          await p.getByText("Проверены документы перевозчика").waitFor();
          await button(p, "Очистить поиск").click();
          assert.equal(await page.inputValue(), "0");
        }
      }
      assert.deepEqual(errors, []);
      console.log(engine.name(), width, "admin OK");
      await p.close();
    }
  } finally {
    await b.close();
  }
}
