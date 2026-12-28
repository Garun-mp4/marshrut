import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import sharp from "sharp";
const b = await (process.argv.includes("webkit") ? webkit : chromium).launch();
const url = process.env.MR_BASE || "http://localhost:5173";
try {
  for (const width of [1440, 820, 390, 320]) {
    const ctx = await b.newContext({
      viewport: { width, height: width > 500 ? 960 : 844 },
      isMobile: width < 500,
      hasTouch: width < 500,
      reducedMotion: width === 320 ? "reduce" : "no-preference",
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(5000);
    p.on("pageerror", console.error);
    const capture = async (name, save = true) => {
      await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(900);
      const full = await p.evaluate(() => document.documentElement.scrollWidth);
      console.log(name, width, full);
      assert(full <= width + 1);
      const img = await p.screenshot();
      if (save)
        await sharp(img)
          .webp({ quality: 90 })
          .toFile("../docs/screens/" + name + width + ".webp");
      await sharp(img)
        .resize({ width: Math.min(width, 940) })
        .png()
        .toFile("../.local/" + name + width + ".png");
    };
    await p.goto(url);
    await p.locator(".localnav").waitFor();
    await capture("landing");
    if (width <= 820) {
      await p.getByLabel("Меню").click();
      await p.locator("nav.open").waitFor();
      await p.getByLabel("Меню").click();
    }
    for (const id of ["ticket", "crew", "ride"]) {
      await p.locator('.anchors a[href="#' + id + '"]').click();
      await p.waitForFunction((id) => {
        const top = document.getElementById(id).getBoundingClientRect().top;
        const height = document
          .querySelector(".localnav")
          .getBoundingClientRect().height;
        return location.hash === "#" + id && top >= height && top < height + 12;
      }, id);
    }
    if (width !== 320) await p.getByLabel("Пауза").click();
    await p.getByLabel("Далее").click();
    await p.waitForFunction(
      () =>
        document
          .querySelectorAll(".playback button")[2]
          .getAttribute("aria-current") === "true",
    );
    await capture("gallery", false);
    if (width === 390 && !process.argv.includes("webkit")) {
      const cdp = await ctx.newCDPSession(p);
      const box = await p.locator(".slides").boundingBox();
      const touch = (type, x) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: type === "touchEnd" ? [] : [{ x, y: box.y + 100 }],
        });
      await touch("touchStart", 75);
      for (let x = 85; x < 330; x += 15) {
        await touch("touchMove", x);
        await p.waitForTimeout(15);
      }
      await touch("touchEnd", 0);
      await p.waitForFunction(
        () =>
          document
            .querySelectorAll(".playback button")[1]
            .getAttribute("aria-current") === "true",
      );
      await p.getByLabel("Далее").click();
      await p.waitForFunction(
        () =>
          document
            .querySelectorAll(".playback button")[2]
            .getAttribute("aria-current") === "true",
      );
      console.log("touch swipe OK");
    }
    await p.waitForTimeout(500);
    await p.locator(".slides").press("ArrowRight");
    await p.waitForFunction(
      () =>
        document
          .querySelectorAll(".playback button")[3]
          .getAttribute("aria-current") === "true",
    );
    if (width === 320) {
      await p.getByLabel("Воспроизвести").click();
      await p.mouse.move(1, 1);
      await p
        .locator(".playback button:nth-child(2)[aria-current=true]")
        .waitFor({ timeout: 11000 });
      await p.getByLabel("Пауза").click();
    }
    await p.evaluate(async () => {
      for (let i = 0; i < 100; i++) {
        scrollBy(0, 22);
        await new Promise(requestAnimationFrame);
      }
    });
    await p.locator("#crew").evaluate((el) => el.scrollIntoView());
    await capture("crew", false);
    await p.locator(".localnav .btn").click();
    await p.getByText("Завтра", { exact: true }).click();
    await p.locator(".result").first().waitFor();
    await capture("results", false);
    await p.locator(".result .btn").first().click();
    await p
      .getByRole("button", { name: "Выбрать место", exact: true })
      .waitFor();
    await capture("details", false);
    await p.getByRole("button", { name: "Выбрать место", exact: true }).click();
    await p.locator(".chair").first().waitFor();
    await capture("seats", false);
    await ctx.close();
  }
  const p = await b.newPage();
  await p.route("**/media/*", async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await r.abort().catch(() => {});
  });
  await p.goto(url, { waitUntil: "domcontentloaded" });
  await p.locator(".localnav .btn").click();
  await p.getByText("Завтра", { exact: true }).click();
  await p.locator(".result").first().waitFor({ timeout: 2600 });
  console.log("media stalled, search OK");
} finally {
  await b.close();
}
