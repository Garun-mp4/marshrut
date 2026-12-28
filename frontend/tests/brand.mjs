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
          return red === (dark ? 255 : 0) && alpha === 255;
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
    const bg = await logo.evaluate(
      (link) =>
        getComputedStyle(link.closest(".global, .appbar, footer"))
          .backgroundColor,
    );
    assert.equal(parseInt(bg.slice(4)) < 128, dark);
  }
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 320, height: 844 },
      colorScheme: "light",
    });
    await page.goto((process.env.MR_BASE || "http://localhost:5173") + "/");
    await page.locator("footer .brand").waitFor();
    await checkBrand(page, "light");
    await checkBrand(page, "dark");
    await page.locator(".localnav .btn").click();
    await page.locator(".appbar .brand").waitFor();
    await checkBrand(page, "dark");
    await checkBrand(page, "light");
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
