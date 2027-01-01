import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

async function checkBrand(page, scheme) {
  await page.emulateMedia({ colorScheme: scheme });
  const dark = scheme === "dark";
  await page.waitForFunction(
    (dark) => {
      const logos = [...document.querySelectorAll(".brand img")];
      return (
        logos.length &&
        logos.every((img) => {
          if (!img.complete || !img.naturalWidth) return false;
          const ctx = document.createElement("canvas").getContext("2d");
          ctx.drawImage(img, 0, 0, 100, 100);
          const [red, , , alpha] = ctx.getImageData(40, 50, 1, 1).data;
          const onBlack = dark || !!img.closest(".appbar");
          return red === (onBlack ? 255 : 0) && alpha === 255;
        })
      );
    },
    dark,
    { timeout: 5000 },
  );
  const icons = await page
    .locator('link[rel="icon"]')
    .evaluateAll((links) =>
      links
        .filter((link) => matchMedia(link.media).matches)
        .map((link) => link.href),
    );
  assert.equal(icons.length, 1);
  assert.ok(icons[0].includes(dark ? "logo-white" : "logo-black"));
  for (const logo of await page.locator(".brand").all()) {
    const { bg, header } = await logo.evaluate((link) => ({
      bg: getComputedStyle(link.closest(".appbar, footer")).backgroundColor,
      header: !!link.closest(".appbar"),
    }));
    assert.equal(parseInt(bg.slice(4)) < 128, header || dark);
  }
}

async function headerLayout(page) {
  const header = page.locator(".appbar");
  assert.equal(await header.locator(".account").innerText(), "Войти");
  assert.deepEqual(
    await header.locator("nav a").evaluateAll((links) =>
      links.map((a) => [a.textContent, a.getAttribute("href")]),
    ),
    [
      ["Найти рейс", "/app"],
      ["Мои поездки", "/app/orders"],
      ["Для водителей", "/app/driver"],
      ["Для компаний", "/app/business"],
    ],
  );
  const layouts = [];
  for (const width of [320, 390, 820, 821, 1280, 1920]) {
    await page.setViewportSize({ width, height: 844 });
    const layout = await page.locator(".appbar").evaluate(async (bar) => {
      await document.fonts.ready;
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      );
      const bounds = (el) => el.getBoundingClientRect().toJSON();
      const link = bar.querySelector("nav a");
      const font = getComputedStyle(link);
      return {
        bar: bounds(bar),
        logo: bounds(
          bar.querySelector(innerWidth < 375 ? ".brand img" : ".brand"),
        ),
        content: bounds(bar.querySelector(".wrap")),
        color: getComputedStyle(bar).backgroundColor,
        font: [font.fontSize, font.fontWeight, font.lineHeight],
        overflow: bar.scrollWidth - bar.clientWidth,
      };
    });
    assert.equal(layout.bar.y, 0);
    assert.equal(layout.bar.height, 56);
    assert.equal(layout.overflow, 0);
    layouts.push(layout);
  }
  return layouts;
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 320, height: 844 },
      colorScheme: "light",
    });
    await page.route("**/api/v1/**", (route) =>
      route.fulfill({ json: route.request().url().endsWith("/me") ? {} : [] }),
    );
    await page.goto((process.env.MR_BASE || "http://localhost:5173") + "/");
    await page.locator("footer .brand").waitFor();
    await checkBrand(page, "light");
    await checkBrand(page, "dark");
    const landing = await headerLayout(page);
    await page.locator('.appbar nav a[href="/app"]').click();
    await page.locator(".landing").waitFor({ state: "detached" });
    await page.locator(".appbar .brand").waitFor();
    await checkBrand(page, "dark");
    await checkBrand(page, "light");
    assert.deepEqual(await headerLayout(page), landing);
    if (engine === chromium) {
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await page.context().setOffline(true);
      await page.reload();
      await checkBrand(page, "dark");
      await checkBrand(page, "light");
    }
    console.log(engine.name(), "brand OK");
  } finally {
    await browser.close();
  }
}
