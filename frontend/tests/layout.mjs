import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import sharp from "sharp";
import jsQR from "jsqr";
import { checkFilmScroll } from "./landingFilms.mjs";
const films = ["reveal", "seats", "baggage", "departure"];
const b = await (process.argv.includes("webkit") ? webkit : chromium).launch();
const url = process.env.MR_BASE || "http://localhost:5173";
try {
  await checkFilmScroll(b, url);
  // Exercise both paths even when the runner itself has limited resources.
  for (const hints of [
    {},
    {
      hardwareConcurrency: 2,
      deviceMemory: 2,
      connection: { downlink: 0.6, rtt: 500, effectiveType: "3g" },
    },
    { connection: { saveData: true } },
  ]) {
    const page = await b.newPage({
      viewport: { width: 480, height: 820 },
      reducedMotion: "no-preference",
      serviceWorkers: "block",
    });
    await page.addInitScript(
      (hints) => {
        for (const [key, value] of Object.entries(hints))
          Object.defineProperty(navigator, key, { value });
      },
      { hardwareConcurrency: 8, deviceMemory: 8, connection: {}, ...hints },
    );
    const requests = [];
    page.on("request", (r) => {
      if (r.url().endsWith(".mp4")) requests.push(r.url().split("/").pop());
    });
    await page.goto(url);
    const hero = page.locator(".hero .ride-film");
    await hero.waitFor();
    const animated = !hints.connection?.saveData;
    assert.equal(
      await page.locator(".landing").getAttribute("data-motion"),
      String(animated),
    );
    assert(
      await hero.evaluate((film) =>
        film.previousElementSibling.matches(".hero-action"),
      ),
    );
    assert.equal(await page.locator(".ride-film").count(), films.length);
    if (animated) {
      // Some test engines do not ship an H.264 decoder.
      const supported = await page.evaluate(
        () => !!document.createElement("video").canPlayType("video/mp4"),
      );
      if (supported) {
        for (const name of films) {
          const scene = page.locator('[data-film="' + name + '"]');
          await scene.evaluate((el) => el.scrollIntoView({ block: "center" }));
          await scene
            .locator('video[data-ready="true"]')
            .waitFor({ timeout: 5000 });
          assert.equal(
            await page.locator('[data-final="false"] video').count(),
            1,
          );
          // WebKit can fetch native media outside Playwright's request events.
          assert(
            (
              await scene.locator("video").evaluate((v) => v.currentSrc)
            ).endsWith(name + "-small.mp4"),
          );
          assert.equal(await scene.locator("button").count(), 0);
          const video = scene.locator("video");
          assert(
            await video.evaluate(
              (v) =>
                v.muted &&
                v.playsInline &&
                !v.paused &&
                !v.controls &&
                v.duration <= 5,
            ),
          );
          // Let each scene finish naturally, without clicking or seeking.
          await video.evaluate((v) =>
            v.addEventListener(
              "ended",
              () => {
                v.parentElement.dataset.played = "yes";
              },
              { once: true },
            ),
          );
          await page
            .locator(`[data-film="${name}"][data-final="true"]`)
            .waitFor({ timeout: 8000 });
          assert.equal(await scene.getAttribute("data-played"), "yes");
          assert(
            await video.evaluate(
              (v) => v.ended && v.paused && getComputedStyle(v).opacity === "1",
            ),
          );
        }
        await hero.scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        assert.equal(await page.locator(".ride-film button").count(), 0);
        assert(
          await page
            .locator(".ride-film video")
            .evaluateAll(
              (videos, count) =>
                videos.length === count &&
                videos.every((v) => v.ended && v.paused),
              films.length,
            ),
        );
        if (b.browserType() === chromium)
          assert.equal(requests.length, films.length);
      }
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.locator("video").first().waitFor({ state: "detached" });
    } else {
      await page.waitForTimeout(380);
      assert.deepEqual(requests, []);
      assert.equal(
        await page.locator('[data-final="true"]').count(),
        films.length,
      );
      assert(
        (await hero.locator("img").evaluate((el) => el.currentSrc)).endsWith(
          "reveal-small.webp",
        ),
      );
      assert.equal(await page.locator("video").count(), 0);
    }
    assert.equal(
      await page
        .locator(".landing")
        .evaluate((el) => el.getAnimations({ subtree: true }).length),
      0,
    );
    await page.locator(".hero-action .btn").click();
    await page.getByLabel("Дата отправления").waitFor();
    await page.close();
  }
  // A rejected autoplay promise must leave a useful static composition.
  const denied = await b.newPage({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
    reducedMotion: "no-preference",
  });
  await denied.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.dataset.denied) return play.call(this);
      this.dataset.denied = "true";
      return Promise.reject(
        new DOMException("Autoplay blocked", "NotAllowedError"),
      );
    };
  });
  await denied.goto(url);
  const finalImage = denied.locator('.hero [data-final="true"] img');
  await finalImage.waitFor({ timeout: 6000 });
  await finalImage.evaluate((el) => el.decode());
  assert(
    (await finalImage.evaluate((el) => el.currentSrc)).endsWith(
      "reveal-small.webp",
    ),
  );
  const retry = denied
    .getByRole("button", { name: /Воспроизвести видео/ })
    .first();
  await retry.waitFor();
  if (
    await denied.evaluate(
      () => !!document.createElement("video").canPlayType("video/mp4"),
    )
  ) {
    await retry.click();
    await denied
      .locator('.hero video[data-ready="true"]')
      .waitFor({ timeout: 6000 });
    assert.equal(await denied.locator(".hero .film-play").count(), 0);
    await denied.emulateMedia({ reducedMotion: "reduce" });
    await denied.locator(".ride-film video").waitFor({ state: "detached" });
  }
  await denied.close();
  for (const width of [1440, 820, 768, 390, 320]) {
    const ctx = await b.newContext({
      viewport: {
        width,
        height: width === 320 ? 568 : width > 500 ? 960 : 844,
      },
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
    const waitForBar = (shown) =>
      p.waitForFunction((shown) => {
        const bar = document.querySelector(".appbar").getBoundingClientRect();
        return shown ? bar.top === 0 : bar.bottom <= 0;
      }, shown);
    const primary = p.locator(".hero-action .btn");
    await primary.waitFor();
    await capture("landing");
    await waitForBar(true);
    assert.equal(await p.locator(".hero a").count(), 1);
    assert.equal(
      await p.locator(".hero h1").textContent(),
      "Бронируйте места у водителей онлайн",
    );
    assert.equal(
      await p.locator(".hero p").textContent(),
      "Выберите междугородний рейс и место в салоне. Без звонков.",
    );
    if (width <= 820) {
      await p.getByLabel("Меню").click();
      await p.locator("nav.open").waitFor();
    }
    const orders = p.locator('.appbar nav a[href="/app/orders"]');
    assert(await orders.isVisible());
    if (width <= 820) await p.getByLabel("Меню").click();
    const note = await p.locator(".demo-note").boundingBox();
    const search = await primary.boundingBox();
    assert(
      note.y >= 0 &&
        note.y + note.height <= search.y &&
        search.y + search.height <= 568,
    );
    assert.match(
      await p.locator(".demo-note").innerText(),
      /деньги не списываются/,
    );
    const height = await p.evaluate(
      () => document.documentElement.scrollHeight,
    );
    await p.evaluate((y) => scrollTo(0, y), search.y + search.height + 2);
    await waitForBar(false);
    await p.evaluate(() => scrollBy(0, -1));
    await waitForBar(true);
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollHeight),
      height,
    );
    await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await waitForBar(false);
    await p.evaluate(() => scrollTo(0, 0));
    await primary.focus();
    await waitForBar(true);
    const aligned = (id) => {
      const top = document.getElementById(id).getBoundingClientRect().top;
      const height = document
        .querySelector(".appbar")
        .getBoundingClientRect().height;
      // The last section may reach the end of the page before the sticky bar.
      const atEnd =
        Math.abs(
          document.documentElement.scrollHeight - innerHeight - scrollY,
        ) < 2;
      return (
        location.hash === "#" + id &&
        top >= height &&
        (top < height + 12 || (atEnd && top < innerHeight))
      );
    };
    for (const id of ["ticket", "crew", "ride"]) {
      await p.goto(url + "#" + id);
      await p.waitForFunction(aligned, id);
      assert.equal(await p.evaluate(() => document.activeElement.id), id);
      await p.reload();
      await p.locator("#" + id).waitFor();
      await p.evaluate(() => document.fonts.ready);
      await p.waitForFunction(aligned, id);
    }
    const ride = p.locator("#ride");
    for (const text of [
      "Время и место посадки",
      "Места рядом",
      "Цена с багажом",
      "до 10 минут",
      "Бронь подтверждена",
    ]) {
      const part = ride.getByText(text).first();
      await part.scrollIntoViewIfNeeded();
      const box = await part.boundingBox();
      assert(box.x >= 0 && box.x + box.width <= width + 1, text);
    }
    assert.equal(await ride.locator("button").count(), 0);
    assert.equal(await ride.locator(".ride-film").count(), 2);
    assert.deepEqual(
      await ride.locator("ol li .step-number").allTextContents(),
      ["1", "2", "3"],
    );
    assert.match(await ride.innerText(), /не закрепляет места/);
    await capture("conditions", false);
    const answers = [/Лист ожидания/, /уведомления/, /подтвердить возврат/];
    const items = p.locator("details");
    assert.equal(await items.count(), answers.length);
    for (const [index, pattern] of answers.entries()) {
      const item = items.nth(index);
      const summary = item.locator("summary");
      await summary.press("Enter");
      const answer = item.locator("p");
      await answer.waitFor();
      assert.match(await answer.innerText(), pattern);
      await summary.press("Space");
      assert(await answer.isHidden());
    }
    assert.equal(await p.locator(".closing .btn").getAttribute("href"), "/app");
    assert.equal(
      await p.locator("#ticket a").getAttribute("href"),
      "/app/orders",
    );
    const example = p.locator("#ticket figure");
    assert.match(await example.innerText(), /Учебный пример/);
    assert.match(
      await example.innerText(),
      /Код брони для посадки не подходит/,
    );
    const qr = example.getByRole("img", { name: /QR-кода пассажира/ });
    const { data, info } = await sharp(await qr.screenshot())
      .extend({ top: 20, bottom: 20, left: 20, right: 20, background: "white" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(
      jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data,
      await example.locator("strong").last().textContent(),
    );
    if (width === 320) {
      const larger = await p.addStyleTag({
        content: "html{font-size:34px!important}",
      });
      assert.equal(
        await p.locator("html").evaluate((el) => getComputedStyle(el).fontSize),
        "34px",
      );
      await p.goto(url + "#ticket");
      await p.waitForFunction(() => {
        const title = document
          .querySelector("#ticket h2")
          .getBoundingClientRect();
        const bar = document.querySelector(".appbar").getBoundingClientRect();
        return title.top >= bar.bottom && title.top < innerHeight;
      });
      await capture("landing-large", false);
      await larger.evaluate((e) => e.remove());
      await p.goBack();
      await p.waitForFunction(aligned, "ride");
    }
    await p.evaluate(async () => {
      for (let i = 0; i < 100; i++) {
        scrollBy(0, 22);
        await new Promise(requestAnimationFrame);
      }
    });
    await p.locator("#crew").evaluate((el) => el.scrollIntoView());
    await capture("crew", false);
    await p.locator("#ticket").evaluate((el) => el.scrollIntoView());
    await waitForBar(true);
    if (width <= 820) await p.getByLabel("Меню").click();
    await p.locator('.appbar nav a[href="/app"]').click();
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
  const failed = await b.newPage({
    viewport: { width: 320, height: 568 },
    serviceWorkers: "block",
  });
  await failed.route("**/media/**", (r) => r.abort());
  await failed.goto(url);
  await failed.locator(".hero h1").waitFor();
  await failed.locator(".hero .ride-film").waitFor({ state: "detached" });
  await failed.locator("#ticket").scrollIntoViewIfNeeded();
  await failed
    .locator("#ticket")
    .getByRole("img", { name: /QR-кода пассажира/ })
    .waitFor();
  await failed.locator(".hero-action a").click();
  await failed.getByLabel("Дата отправления").waitFor();
  await failed.close();
  const p = await b.newPage();
  await p.route("**/media/**", async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await r.abort().catch(() => {});
  });
  await p.goto(url, { waitUntil: "domcontentloaded" });
  await p.locator(".hero-action .btn").click();
  await p.getByText("Завтра", { exact: true }).click();
  await p.locator(".result").first().waitFor({ timeout: 2600 });
  console.log("media stalled, search OK");
} finally {
  await b.close();
}
