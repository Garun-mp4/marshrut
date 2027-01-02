// Run after npm run build. All vehicles, mutations and roles are local fixtures.
import { chromium, webkit, firefox } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  configFile: false,
  preview: { port: 5287, strictPort: true },
});
const url = "http://localhost:5287/app/driver/cab/seats";
const rows = [
  [1, 2, -1, 3],
  [4, 5, -1, 6],
  [7, 8, -1, 9],
  [10, 11, -1, 12],
  [13, 14, 15, 16],
];
const spec = {
  name: "Crafter · М100РТ",
  rows,
  quota: rows.flat().filter((x) => x > 0),
  count: 16,
  mass: 40000,
  units: 4,
  bagPrice: 15000,
};
const me = {
  id: 3,
  name: "Артём",
  roles: [{ role: "driver", carrier_id: 1, carrier__name: "Северный берег" }],
};
try {
  for (const engine of [chromium, webkit, firefox]) {
    const b = await engine.launch();
    try {
      const p = await b.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: engine !== firefox,
        locale: "ru-RU",
        serviceWorkers: "block",
      });
      p.setDefaultTimeout(12000);
      const errors = [],
        writes = [];
      p.on("pageerror", (err) => {
        errors.push(err.message);
        console.log(err.message);
      });
      let editor = true;
      let vehicle = spec;
      const fixture = (r) => {
        const req = r.request(),
          path = new URL(req.url()).pathname.split("/").at(-1);
        if (req.method() === "POST") {
          writes.push(req.postDataJSON());
          return r.fulfill({ json: { id: 5 } });
        }
        return r.fulfill({
          json:
            path === "me"
              ? me
              : path === "driver"
                ? []
                : {
                    editor,
                    vehicles: [{ id: 1, spec: vehicle }],
                    p: { ready: true },
                    alerts: [],
                    trips: [],
                    patterns: [],
                    stops: [],
                  },
        });
      };
      await p.route("**/api/v1/**", fixture);
      const q = (s) => p.locator(s);
      const button = (name) => p.getByRole("button", { name, exact: true });
      const click = (name) => button(name).click();
      await p.goto(url);
      await q(".fleet-summary").click();
      await q(".builder").waitFor();
      await p.waitForFunction(() => {
        const seat = document.querySelector(".builder .chair");
        return (
          seat &&
          seat.getBoundingClientRect().bottom <=
            document.querySelector(".work-next").getBoundingClientRect().top
        );
      });
      const seat = () => button("Место 8, ряд 3");
      const dialog = q(".sheet-anchored");

      const center = async (el) => {
        await el.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await p.waitForTimeout(210);
      };
      for (const width of [320, 390, 700, 701, 820, 821, 1280]) {
        await p.setViewportSize({ width, height: width === 320 ? 640 : 844 });
        await center(seat());
        await seat().tap();
        await dialog.waitFor();
        await p.waitForTimeout(230);
        const a = await q(".builder .selected").boundingBox(),
          d = await dialog.boundingBox();
        assert(
          d.x >= 0 &&
            d.x + d.width <= width &&
            d.y >= 0 &&
            d.y + d.height <= p.viewportSize().height,
        );
        assert(
          a.x + a.width <= d.x ||
            a.y + a.height <= d.y ||
            a.y >= d.y + d.height,
          engine.name() + " " + width,
        );
        assert.equal(
          await dialog.getAttribute("data-side"),
          width === 1280 ? "right" : d.y < a.y ? "above" : "below",
        );
        assert(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        assert(
          await q(".builder button").evaluateAll((bs) =>
            bs.every((b) => b.offsetWidth >= 44 && b.offsetHeight >= 44),
          ),
        );
        await p.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
        assert(await seat().evaluate((e) => e === document.activeElement));
      }
      const desktop = await b.newPage({ serviceWorkers: "block" });
      desktop.setDefaultTimeout(12000);
      await desktop.route("**/api/v1/**", fixture);
      await desktop.goto(url);
      await desktop.locator(".fleet-summary").click();
      const chair = desktop.getByRole("button", { name: "Место 8, ряд 3" });
      const menu = desktop.locator(".sheet-anchored");
      await center(chair);
      await chair.hover();
      await desktop.waitForTimeout(200);
      assert(
        await chair.evaluate((el) => getComputedStyle(el).filter !== "none"),
      );
      await desktop.mouse.down();
      assert(await chair.evaluate((el) => el.hasAttribute("data-pressed")));
      await desktop.mouse.up();
      await menu.waitFor();
      assert.equal(
        await menu.evaluate((el) => getComputedStyle(el).animationName),
        "sheet-enter",
      );
      await desktop.mouse.click(10, 300);
      await menu.waitFor({ state: "detached" });
      await desktop.close();
      await p.emulateMedia({ reducedMotion: "reduce" });
      await p.setViewportSize({ width: 390, height: 844 });
      await center(seat());
      await seat().press("Enter");
      assert.equal(
        await dialog.evaluate((el) => getComputedStyle(el).animationName),
        "none",
      );
      await click("Проход");
      assert.equal(await q(".builder .chair:not(.empty-cell)").count(), 15);
      await click("Проход, ряд 3, позиция 2");
      await click("Дверь");
      await click("Дверь, ряд 3, позиция 2");
      await click("Пусто");
      await click("Пусто, ряд 3, позиция 2");
      await click("Кресло");
      await seat().waitFor();
      await click("Место 8, ряд 3");
      await click("Проход");
      await p.keyboard.press("Control+z");
      await seat().waitFor();
      await p.keyboard.press("Control+Shift+z");
      assert.equal(await q(".builder .chair:not(.empty-cell)").count(), 15);
      await click("Отменить");
      await p.emulateMedia({ reducedMotion: "no-preference" });
      await seat().tap();
      await p.getByRole("switch", { name: "Только у перевозчика" }).click();
      await q(".builder .offline").waitFor();
      await click("Ряд 3");
      await click("Повторить ряд ниже");
      assert.equal(await q(".builder .offline").count(), 1);
      assert.equal(await q(".builder .seatrow").count(), 6);
      await click("Ряд 3");
      await click("Выше");
      await button("Место 5 · резерв, ряд 2").waitFor();
      await click("Ряд 2");
      await click("Ниже");
      await click("Ряд 3");
      await click("Заменить ряд");
      await click("1 + 2");
      await q(".decision-body").filter({ hasText: "№ 8" }).waitFor();
      await q(".decision-actions button").first().click();
      await click("1 + 2");
      await q(".decision-accept").click();
      assert.equal(await q(".builder .offline").count(), 0);
      await click("Отменить");
      await click("Ряд 3");
      await click("Заменить ряд");
      await click("Сзади 4");
      assert.equal(await q(".builder .offline").count(), 1);
      await click("Ряд 3");
      await click("Удалить ряд");
      await q(".decision-accept").click();
      assert.equal(await q(".builder .seatrow").count(), 5);
      await click("Добавить ряд");
      await click("2 + 2");
      assert.equal(await q(".builder .seatrow").count(), 6);
      await p.setViewportSize({ width: 320, height: 680 });
      await center(q(".builder .seatrow").last());
      assert(
        await q(".builder .seatrow")
          .last()
          .locator("button")
          .evaluateAll((bs) => bs.every((b) => b.offsetWidth >= 44)),
      );
      await click("Резерв");
      await button("Место 14, ряд 5").tap();
      await button("Место 15, ряд 5").tap();
      assert.equal(await q(".builder .offline").count(), 2);
      await click("Вид пассажира");
      assert.equal(await q(".builder button:enabled").count(), 0);
      await p.reload();
      await click("Продолжить настройку");
      assert.equal(await q(".builder .offline").count(), 2);
      await click("Далее");
      await click("Далее");
      await click("Изменить резерв");
      assert.equal(await button("Резерв").getAttribute("aria-pressed"), "true");
      await click("Готово");
      await button("Изменить резерв").waitFor();
      await click("Далее");
      await click("Далее");
      await click("Сохранить версию");
      await q(".decision-accept").click();
      await q(".saved-vehicle").waitFor();
      assert.equal(writes.length, 1);
      assert.equal(writes[0].spec.count, 20);
      assert.equal(writes[0].spec.quota.length, 18);
      assert(
        !writes[0].spec.quota.includes(14) &&
          !writes[0].spec.quota.includes(15),
      );
      vehicle = { ...spec, count: 1, quota: [1], rows: [[1]] };
      await p.reload();
      await q(".fleet-summary").click();
      await click("Место 1, ряд 1");
      await click("Пусто");
      await dialog
        .getByRole("alert")
        .filter({ hasText: "хотя бы одно кресло" })
        .waitFor();
      const all = Array.from({ length: 80 }, (_, i) => i + 1);
      vehicle = {
        ...spec,
        count: 80,
        quota: all,
        rows: Array.from({ length: 14 }, (_, i) => all.slice(i * 6, i * 6 + 6)),
      };
      await p.reload();
      await q(".fleet-summary").click();
      await click("Ряд 1");
      await click("Повторить ряд ниже");
      await dialog
        .getByRole("alert")
        .filter({ hasText: "до 80 мест" })
        .waitFor();
      assert.equal(await q(".builder .chair").count(), 80);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      vehicle = spec;
      editor = false;
      await p.reload();
      await q(".fleet-summary").click();
      await q(".cabin").waitFor();
      assert.equal(await q(".cabin-editor").count(), 0);
      assert.deepEqual(errors, []);
      console.log(engine.name(), "OK");
    } finally {
      await b.close();
    }
  }
} finally {
  await server.close();
}
