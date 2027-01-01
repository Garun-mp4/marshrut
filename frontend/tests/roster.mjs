// No live passenger data, device assignments or boarding events.
import { chromium, webkit, firefox } from "playwright";
import assert from "node:assert/strict";
import { acceptDecision } from "./decide.mjs";
const base = process.env.MR_BASE || "http://localhost:5174";
const out = process.env.MR_LOCAL;
const stops = [
  {
    city: "Астрахань",
    address: "Вокзальная площадь, 1",
    landmark: "Синий навес у главного входа",
    at: "2031-01-03T05:30:00Z",
    zone: "Europe/Astrakhan",
  },
  {
    city: "Кизляр",
    address: "Привокзальная площадь, 2",
    at: "2031-01-03T10:20:00Z",
    zone: "Europe/Moscow",
  },
  {
    city: "Махачкала",
    address: "Автовокзал",
    at: "2031-01-03T12:40:00Z",
    zone: "Europe/Moscow",
  },
];
const bus = {
  name: "Стандарт · М100РТ",
  bagPrice: 15000,
  rows: [
    [1, 2, -1, 3],
    [4, 5, -1, 6],
  ],
  limit: 6,
  units: 10,
  mass: 100000,
};
for (const engine of [chromium, webkit, firefox]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(6000);
    const errors = [],
      posts = [];
    const m = {
      id: 4,
      driver: 2,
      assignment: 1,
      company: 1,
      day: "2031-01-03",
      rev: 12,
      paymentVersion: 1,
      phase: "arrived",
      state: { phase: "arrived", index: 0, seq: 0 },
      bus,
      stops,
      fares: { "0-1": 145000, "0-2": 220000 },
      saved: Date.now(),
      people: Array.from({ length: 14 }, (_, i) => ({
        seat: i + 1,
        id: 101 + i,
        code: ["7A15B2", "21ABF4", "AE3954"][i] || "4FEA" + (10 + i),
        a: 0,
        b: 1,
        status: "confirmed",
        board: i === 1 || i === 2,
        paid: i === 2,
        coming: i === 0,
        bags: i === 0 ? 1 : 0,
        units: i === 0 ? 1 : 0,
        large: 0,
        fare: i === 0 ? 160000 : 145000,
      })),
    };
    page.on("pageerror", (err) => errors.push(err.message));
    await page.route("**/api/v1/**", (r) => {
      const req = r.request(),
        path = new URL(req.url()).pathname.slice(8);
      if (req.method() === "POST") {
        const data = req.postDataJSON();
        posts.push(data);
        assert.equal(path, "sync");
        assert.equal(data.seq, m.state.seq + 1);
        assert.equal(data.assignment, m.assignment);
        assert(data.device);
        const p = m.people.find((p) => p.id === data.seatId);
        if (data.kind === "undo") delete p[data.field];
        else if (data.kind === "close") m.state.phase = "closed";
        else p[data.kind] = true;
        m.state.seq++;
        m.rev++;
        return r.fulfill({ json: { rev: m.rev } });
      }
      if (path === "orders/demo") {
        return r.fulfill({
          json: {
            id: "demo",
            trip: {
              ...m,
              carrier: "Северный берег",
              driver: "Артём",
              contact: "+7 000 000-00-02",
            },
            status: "confirmed",
            a: 0,
            b: 1,
            code: "8A452E",
            people: [{ ...m.people[0], active: true, mine: true }],
            total: 160000,
            history: [],
            created: "2031-01-02T10:20:00Z",
          },
        });
      }
      return r.fulfill({
        json:
          path === "me"
            ? {
                id: 2,
                name: "Артём",
                roles: [
                  {
                    carrier_id: 1,
                    role: "driver",
                    carrier__name: "Северный берег",
                  },
                ],
              }
            : path === "work"
              ? { p: { ready: false }, alerts: [{}] }
              : path === "driver"
                ? [
                    m,
                    ...Array.from({ length: 6 }, (_, i) => ({
                      ...m,
                      day: "2031-01-0" + (4 + i),
                      phase: "ready",
                      id: 10 + i,
                      stops: stops.slice(0, 2).map((s) => ({
                        ...s,
                        at: s.at.replace("-03T", "-0" + (4 + i) + "T"),
                      })),
                    })),
                  ]
                : path.startsWith("driver-card")
                  ? { reviews: [] }
                  : m,
      });
    });
    async function shot(name) {
      await page.evaluate(() => document.fonts.ready);
      if (out && engine === chromium)
        await page.screenshot({ path: out + "/roster-" + name + ".png" });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        name,
      );
    }
    const button = (name) =>
      page
        .getByRole("button", { name, exact: typeof name === "string" })
        .first();
    const click = async (name) => button(name).click();
    await page.goto(base + "/app/orders/demo");
    await click(/Увеличить код пассажира/);
    const qr = await page.locator(".large-qr").screenshot();
    await page.goto(base + "/app/driver/cab/trips");
    await page.locator(".duty").first().waitFor();
    await shot("trips");
    await page.locator(".duty-days button").nth(2).click();
    assert.equal(await page.locator(".duty").count(), 2);
    assert.equal(await page.locator(".duty.live").count(), 1);
    await click("Все дни");
    assert.equal(await page.locator(".duty").count(), 7);
    await page.locator(".duty").first().click();
    await page.locator(".person").first().waitFor();
    const normal = m.people;
    m.people = [
      ...normal,
      ...Array.from({ length: 66 }, (_, i) => ({
        ...normal[3],
        seat: i + 15,
        id: 115 + i,
        code: "BB" + String(i).padStart(4, "0"),
      })),
    ];
    await page.reload();
    await page.locator(".person").nth(79).waitFor();
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.locator(".person").count(), 80);
      await page.locator(".person").last().scrollIntoViewIfNeeded();
      await shot("large" + width);
    }
    m.people = normal;
    await page.reload();
    await page.locator(".person").first().waitFor();
    for (const width of [320, 1280, 390]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      await shot(width);
      assert(
        await page
          .locator(".r-tabs button")
          .evaluateAll((tabs) =>
            tabs.every(
              (t) => t.scrollWidth <= t.clientWidth + 1 && t.offsetHeight >= 44,
            ),
          ),
      );
      const dock = await page.locator(".r-dock").boundingBox();
      const searchBox = await page.locator(".r-find").boundingBox();
      assert(dock.y >= searchBox.y + searchBox.height);
    }
    await click("QR рейса");
    await page.getByRole("dialog").locator(".r-qr > svg").waitFor();
    const tripCode = await page.locator(".r-qr").screenshot();
    await click("Закрыть");
    await click("Сканировать билет");
    await shot("scan");
    async function scan(buffer) {
      await page
        .getByLabel("Фото билета")
        .setInputFiles({ name: "ticket.png", mimeType: "image/png", buffer });
    }
    await scan(tripCode);
    await page.getByText(/Это не код пассажира/).waitFor();
    await scan(qr);
    await page.getByRole("dialog").waitFor({ state: "detached" });
    assert.equal(await page.getByLabel(/Номер места,/).inputValue(), "7A15B2");
    assert.equal(await page.locator(".person").count(), 1);
    assert.equal(posts.length, 0);
    await shot("match");
    await click("Очистить поиск");
    if (
      engine === chromium &&
      (await page.evaluate(() => !!navigator.mediaDevices))
    ) {
      // Feed the real passenger QR into a synthetic camera. No device access.
      await page.evaluate(
        async (data) => {
          const image = new Image();
          image.src = data;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          navigator.mediaDevices.getUserMedia = async () => {
            const stream = canvas.captureStream(6);
            window.testTrack = stream.getVideoTracks()[0];
            canvas.getContext("2d").drawImage(image, 0, 0);
            return stream;
          };
        },
        "data:image/png;base64," + qr.toString("base64"),
      );
      await click("Сканировать билет");
      await click("Включить камеру");
      await page.getByRole("dialog").waitFor({ state: "detached" });
      assert.equal(
        await page.evaluate(() => window.testTrack.readyState),
        "ended",
      );
      assert.equal(
        await page.getByLabel(/Номер места,/).inputValue(),
        "7A15B2",
      );
      await click("Очистить поиск");
      await page.evaluate(() => {
        navigator.mediaDevices.getUserMedia = async () => {
          throw new Error("Denied");
        };
      });
      await click("Сканировать билет");
      await click("Включить камеру");
      await page.getByText(/Камера недоступна/).waitFor();
      await click("Ввести код вручную");
      assert.equal(posts.length, 0);
    }
    await click("Бронь по звонку");
    await page.getByRole("dialog").getByLabel("Имя", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(posts.length, 0);
    const search = page.getByLabel(/Номер места,/);
    const list = page.locator(".person");
    await list.last().scrollIntoViewIfNeeded();
    await shot("scroll");
    await search.fill("2");
    assert.equal(await list.count(), 1);
    await search.fill("7a15");
    await list.getByText("7A15B2").waitFor();
    await click("Сел");
    await click("Назад");
    assert.equal(posts.length, 0);
    await click("Сел");
    await acceptDecision(page);
    await list.getByText("✓ Сел").waitFor();
    await click("Принять оплату");
    await acceptDecision(page);
    await list.getByText("✓ Оплачено").waitFor();
    await click(/Действия · место 1 /);
    await shot("actions");
    await click("Отменить · оплата");
    assert(await page.locator(".decision-accept").isDisabled());
    await page.getByLabel("Причина исправления").fill("Пример исправления");
    await acceptDecision(page);
    await page.keyboard.press("Escape");
    await list.getByText("Принять оплату").waitFor();
    await page.locator(".r-tabs button").nth(2).click();
    assert.equal(await list.count(), 2);
    await click("Закрыть посадку");
    await acceptDecision(page);
    await click(/Проверить ·/);
    assert.equal(await list.count(), 11);
    assert.deepEqual(
      posts.map((d) => d.kind),
      ["board", "paid", "undo", "close"],
    );
    if (await page.evaluate(() => !navigator.locks)) {
      await page.context().setOffline(true);
      await page.getByText(/Для отметок нужно/).waitFor();
      assert(await button("Сел").isDisabled());
    }
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      "driver trips, search, boarding, pay, correction, departure checks OK",
    );
  } finally {
    await browser.close();
  }
}
