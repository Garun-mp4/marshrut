import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";

const base = process.env.MR_BASE || "http://127.0.0.1:5173";
for (const engine of [chromium, webkit, firefox]) {
  const browser = await engine.launch();
  try {
    const p = await browser.newPage({
      hasTouch: true,
      isMobile: engine !== firefox,
      serviceWorkers: "block",
      viewport: { width: 390, height: 844 },
    });
    p.setDefaultTimeout(5000);
    await p.route("**/api/v1/**", (r) => r.fulfill({ json: null }));
    await p.goto(base + "/app");
    await p.locator(".appbar").waitFor();
    // Keep controls mounted after activation, using the app's input handlers and CSS.
    await p.evaluate(async () => {
      const box = document.createElement("section");
      box.id = "controls";
      box.style.cssText =
        "position:fixed;inset:0;z-index:9999;background:white;padding:80px 16px;overflow:auto";
      box.innerHTML = `
        <button>Далее</button>
        <a href="#">Подробнее</a>
        <a href="#" class="btn soft">Назад</a>
        <details><summary>Условия</summary></details>
        <button class="plain">Исправить</button>
        <button class="round" disabled>−</button>
        <div class="search"><button class="round">⇄</button></div>
        <div class="r-find"><label><input><button>×</button></label></div>
        <div style="height:150vh"></div>`;
      box.addEventListener("click", (e) => e.preventDefault());
      box.addEventListener("transitionrun", (e) => {
        e.target.dataset[
          e.propertyName === "opacity" ? "pressedOnce" : "animated"
        ] = "yes";
      });
      document.body.append(box);
      await document.fonts.ready;
    });
    const controls = p.locator("#controls :is(button, a, summary)");
    const read = (button) =>
      button.evaluate(async (el) => {
        await new Promise(requestAnimationFrame);
        await Promise.allSettled(el.getAnimations().map((a) => a.finished));
        const {
          opacity,
          filter,
          transform,
          rotate,
          translate,
          backgroundColor,
          color,
          textDecorationColor,
        } = getComputedStyle(el);
        return {
          opacity,
          filter,
          transform,
          rotate,
          translate,
          backgroundColor,
          color,
          textDecorationColor,
        };
      });
    for (const button of await controls.all()) {
      const name = await button.innerText();
      const disabled = await button.isDisabled();
      await p.mouse.move(2, 2);
      const idle = await read(button);
      await button.hover();
      const hover = await read(button);
      await p.mouse.down();
      const down = await read(button);
      await p.mouse.up();
      if (disabled) {
        assert.deepEqual(hover, idle, name);
        assert.deepEqual(down, idle, name);
        continue;
      }
      assert.notDeepEqual(hover, idle, name);
      assert.notDeepEqual(down, hover, name);
      assert.equal(await button.getAttribute("data-animated"), "yes", name);
      assert.equal(await button.getAttribute("data-pressed-once"), "yes", name);
      assert.equal(down.rotate, idle.rotate);
      assert.equal(down.translate, idle.translate);
      await button.tap();
      await p.waitForFunction(
        () => !document.querySelector("#controls :is([data-pressed], :active)"),
      );
      assert.deepEqual(await read(button), idle, name + " after tap");
    }

    const primary = controls.first();
    await primary.scrollIntoViewIfNeeded();
    if (engine === chromium) {
      const session = await p.context().newCDPSession(p);
      const { x, y } = await primary.boundingBox();
      const touch = (type, dy) =>
        session.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: dy === undefined ? [] : [{ x: x + 15, y: y + 15 + dy }],
        });
      await touch("touchStart", 0);
      assert.match((await read(primary)).transform, /0\.975/);
      await touch("touchMove", -25);
      await touch("touchMove", -40);
      await touch("touchEnd");
      await p.waitForFunction(
        () =>
          document.querySelector("#controls").scrollTop > 0 &&
          !document.querySelector("[data-pressed]"),
      );
      await primary.scrollIntoViewIfNeeded();
    }
    await primary.focus();
    await p.keyboard.down("Space");
    assert.match((await read(primary)).transform, /0\.975/);
    await p.keyboard.up("Space");
    await p.emulateMedia({ reducedMotion: "reduce" });
    await primary.hover();
    await p.mouse.down();
    assert.equal((await read(primary)).transform, "none");
    assert.equal(await primary.evaluate((el) => el.getAnimations().length), 0);
    await p.mouse.up();
    console.log(engine.name(), "mouse, touch, keyboard and reduced motion OK");
  } finally {
    await browser.close();
  }
}
