import assert from "node:assert/strict";
import { chromium, webkit, firefox } from "playwright";
import { readFile, readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// Exercise the same portable file a designer opens. No API server or demo account.
const url = pathToFileURL("design/dist/index.html").href;
const source = await readFile("../DESIGN.md", "utf8");
const pages = [...source.matchAll(/^## (.+?) <!-- ([a-z]+) -->/gm)].map(
  ([, title, id]) => ({ title, id }),
);
assert.equal(new Set(pages.map((s) => s.id)).size, pages.length);
assert.deepEqual(await readdir("design/dist"), ["index.html"]);
const tokens = await readFile("src/design/tokens.css", "utf8");
for (const [, name, hex] of source.matchAll(/`(--[\w-]+)` (#[\da-f]+)/g)) {
  assert.ok(tokens.includes(name + ": " + hex + ";"), name);
}
for (const [, name] of tokens.matchAll(/(--[\w-]+):/g))
  assert(source.includes("`" + name + "`"), name);
for (const engine of [chromium, webkit, firefox]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 850 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(5500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (/^http|^file:/.test(r.url()) && r.url().split("#")[0] !== url)
        errors.push(r.url());
    });
    await page.goto(url);
    const button = (name, where = page) =>
      where.getByRole("button", { name, exact: true });
    const demo = page.frameLocator("iframe");
    const go = async (id) => {
      await page.goto(url + "#/" + id);
      await page
        .getByRole("heading", {
          name: pages.find((p) => p.id === id).title,
          level: 1,
          exact: true,
        })
        .waitFor();
    };
    await page.getByRole("link", { name: "Начать работу" }).click();
    await page.locator("main h1").filter({ hasText: "Как работать" }).waitFor();
    assert.equal(await page.locator("aside nav a").count(), pages.length + 1);
    await page.locator("aside input").fill("справочникнесуществует");
    await page.getByText("Совпадений нет.", { exact: false }).waitFor();
    await button("Сбросить поиск").click();
    if (engine === chromium) {
      const download = page.waitForEvent("download");
      await page.locator(".appbar a[download]").click();
      const md = await download;
      assert.equal(md.suggestedFilename(), "DESIGN.md");
      assert.equal(await readFile(await md.path(), "utf8"), source);
      // Verify both the copied content and the fallback for a blocked clipboard.
      await page.evaluate(() =>
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            writeText: async (value) => {
              window.copied = value;
            },
          },
        }),
      );
      await button("Копировать для ИИ").click();
      assert.equal(await page.evaluate(() => window.copied), source);
      await page.evaluate(() => {
        navigator.clipboard.writeText = async () => {
          throw Error("blocked");
        };
      });
      await page.locator(".appbar .ds-copy").click();
      assert.equal(
        await page.getByLabel("Текст для копирования").inputValue(),
        source.replaceAll("\r\n", "\n"),
      );
      const color = await page
        .getByRole("dialog")
        .evaluate((d) => getComputedStyle(d).color);
      assert.equal(color, "rgb(29, 29, 31)");
      await page.keyboard.press("Escape");
    }
    const widths =
      engine === chromium
        ? [320, 390, 700, 701, 820, 821, 901, 1280]
        : [320, 390, 1280];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 780 });
      await page.goto(url + "#/");
      await page.locator(".ds-hero").waitFor();
      if (width === 320) {
        await button("Открыть разделы").click();
        const menu = page.getByRole("dialog");
        await menu.getByRole("textbox").fill("--ink");
        await menu.getByRole("link", { name: "Цвет", exact: true }).click();
        await menu.waitFor({ state: "hidden" });
        await page.locator(".ds-palette").waitFor();
      }
      for (const { id } of pages) {
        await go(id);
        const sample = await page.locator("iframe").count();
        if (sample) await demo.locator(".sample > *").first().waitFor();
        const metrics = await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          );
          const frame = document.querySelector("iframe");
          const inner = frame?.contentDocument.documentElement;
          return [
            document.querySelector(".appbar").clientHeight,
            document.documentElement.scrollWidth - innerWidth,
            inner ? inner.scrollWidth - inner.clientWidth : 0,
          ];
        });
        assert(
          metrics[0] === 56 && metrics[1] <= 1 && metrics[2] <= 1,
          engine.name() + " " + id + " " + width + " " + metrics,
        );
      }
    }
    await go("motion");
    await demo.getByText(/Уменьшение движения включено/).waitFor();
    await button("Повторить", demo).click();
    assert.equal(
      await demo
        .locator(".win-icon")
        .evaluate((el) => getComputedStyle(el).animationName),
      "none",
    );
    await go("states");
    await button("Ошибка", demo).click();
    await button("Повторить", demo).click();
    await button("О рейсе", demo).click();
    await button("Закрыть", demo).click();
    await go("buttons");
    await button("320 px").click();
    assert.equal((await page.locator("iframe").boundingBox()).width, 320);
    await button("Сохранить", demo).click();
    assert(await button("Сохраняем…", demo).isDisabled());
    await demo.getByText("Изменения сохранены.").waitFor();
    await go("roles");
    await demo.getByRole("combobox").selectOption("Пассажир");
    await demo.getByText(/Переключатель скрыт/).waitFor();
    await go("navigation");
    await demo.getByRole("link", { name: "Профиль, Руслан" }).click();
    await demo.getByText("Мой профиль").waitFor();
    await demo.getByRole("link", { name: "Панель водителя" }).click();
    await demo.getByText(/Рейсы и смены/).waitFor();
    await demo
      .getByRole("link", { name: "Настройки водителя, Руслан" })
      .click();
    await demo.getByText("Настройки водителя", { exact: true }).waitFor();
    await go("passwords");
    for (const [label, level] of [
      ["Слабый", 1],
      ["Средняя надёжность", 2],
      ["Надёжный", 3],
      ["Пусто", 0],
    ]) {
      await button(label, demo).click();
      await demo
        .locator('.password-meter[data-level="' + level + '"]')
        .waitFor();
    }
    await go("fields");
    await demo.getByLabel("Имя пассажира").fill("1");
    await button("Наличные", demo).click();
    await demo.getByRole("alert").waitFor();
    await demo.getByRole("switch").click();
    assert(!(await demo.getByRole("switch").isChecked()));
    await go("cards");
    await demo.getByRole("textbox").fill("Север");
    await button("Очистить поиск", demo).click();
    await demo.getByRole("combobox").selectOption("pending");
    assert.equal(await demo.locator(".ad-item").count(), 1);
    await go("dialogs");
    await button("390 px").click();
    await button("Зафиксировать решение", demo).click();
    const accept = button("Закрыть обращение", demo);
    assert(await accept.isDisabled());
    await demo.getByRole("textbox").fill("У входа");
    await accept.click();
    await demo.getByRole("status").filter({ hasText: "У входа" }).waitFor();
    await button("Очистить", demo).click();
    await page.keyboard.press("Escape");
    await demo.getByRole("dialog").waitFor({ state: "hidden" });
    await go("seats");
    await demo.getByRole("button", { name: /Место 3,/ }).click();
    await demo.getByRole("checkbox").check();
    assert.equal(await demo.locator(".seatlist .selected").count(), 2);
    await button("Открыть редактор водителя", demo).click();
    await button("Место 5, ряд 2", demo).click();
    await button("Проход", demo).click();
    assert.equal(
      await demo.locator(".builder .chair:not(.empty-cell)").count(),
      9,
    );
    await button("Отменить", demo).click();
    await button("Место 5, ряд 2", demo).waitFor();
    await go("check");
    await page.locator("main input").first().check();
    await page.getByText(/Проверено 1 из/).waitFor();
    await go("access");
    await go("check");
    await page.getByText(/Проверено 1 из/).waitFor();
    await button("Сбросить").click();
    await page.getByText(/Проверено 0 из/).waitFor();
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), []);
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      pages.length,
      "sections",
      widths.length,
      "widths, controls and isolated storage OK",
    );
  } finally {
    await browser.close();
  }
}
