import assert from "node:assert/strict";
import sharp from "sharp";

export async function checkFilmScroll(browser, url) {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 900 },
      isMobile: width === 390,
      hasTouch: width === 390,
      reducedMotion: "no-preference",
      serviceWorkers: "block",
    });
    try {
      if (
        !(await page.evaluate(() =>
          document.createElement("video").canPlayType("video/mp4"),
        ))
      )
        return;
      await page.addInitScript(() => {
        Object.defineProperties(navigator, {
          hardwareConcurrency: { value: 8 },
          deviceMemory: { value: 8 },
          connection: { value: {} },
        });
        for (const type of ["play", "ended"]) {
          document.addEventListener(
            type,
            ({ target }) => {
              const scene = target.closest("[data-film]");
              if (scene)
                scene.dataset[type] = String(
                  Number(scene.dataset[type] || 0) + 1,
                );
            },
            true,
          );
        }
      });
      await page.goto(url);
      const hero = page.locator('[data-film="reveal"]');
      const seats = page.locator('[data-film="seats"]');
      const center = (scene) =>
        scene.evaluate((el) =>
          el.scrollIntoView({ block: "center", behavior: "instant" }),
        );
      await center(hero);
      const video = hero.locator('video[data-ready="true"]');
      await video.waitFor({ timeout: 6000 });
      // Sample the white backdrop inside the video, beyond the edge gradient.
      const frame = sharp(await hero.screenshot());
      const { width: w, height: h } = await frame.metadata();
      const patch = await frame
        .extract({
          left: Math.floor(w / 2),
          top: Math.floor(h * 0.08),
          width: 16,
          height: 4,
        })
        .removeAlpha()
        .raw()
        .toBuffer();
      assert(
        Math.min(...patch) >= 254,
        "The video background should match the page",
      );

      const original = await video.elementHandle();
      const before = await original.evaluate((v) => v.currentTime);
      await center(seats);
      await seats
        .locator('video[data-ready="true"]')
        .waitFor({ timeout: 6000 });
      await center(hero);
      assert(
        await original.evaluate(
          (v, start) => v.isConnected && !v.paused && v.currentTime > start,
          before,
        ),
        "The original player must keep running while outside the viewport",
      );
      // The second film finishes offscreen. Neither may restart on return.
      for (const scene of [hero, seats]) {
        await page.waitForFunction(
          (el) => el.dataset.final === "true",
          await scene.elementHandle(),
          { timeout: 8000 },
        );
        assert.equal(await scene.getAttribute("data-ended"), "1");
        assert.equal(await scene.getAttribute("data-final"), "true");
      }
      for (const scene of [seats, hero]) {
        await center(scene);
        await page.waitForTimeout(400);
        assert.equal(await scene.getAttribute("data-play"), "1");
        assert(
          await scene.locator("video").evaluate((v) => v.ended && v.paused),
        );
      }
      // Crossing the breakpoint must release both old crops without replaying.
      await page.setViewportSize({
        width: width === 390 ? 1200 : 390,
        height: 844,
      });
      for (const scene of [seats, hero]) {
        await scene
          .locator("video")
          .waitFor({ state: "detached", timeout: 3000 });
        await scene.locator("img").evaluate((img) => img.decode());
        assert.equal(await scene.getAttribute("data-play"), "1");
        assert.equal(await scene.getAttribute("data-final"), "true");
      }
    } finally {
      await page.close();
    }
  }
}
