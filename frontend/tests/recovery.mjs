import { acceptDecision } from "./decide.mjs";
// Isolated demo only. A real SW and HTTP responses, no fixtures.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
const base = process.env.MR_BASE;
assert(
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base) &&
    !base.endsWith(":5173"),
);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 750 } });
ctx.setDefaultTimeout(9000);
async function login(p) {
  await p.getByLabel("Выбрать демоаккаунт").selectOption("+70000000007");
  await p.getByText("Получить код", { exact: true }).click();
  await p
    .getByLabel("Код из СМС")
    .fill((await p.getByText(/Код в симуляторе/).innerText()).slice(-6));
  await p.getByLabel(/PIN/).fill("2718");
  await p.locator("form button").first().click();
}
try {
  let p = await ctx.newPage();
  await ctx.setOffline(true);
  await assert.rejects(p.goto(base + "/app/driver"));
  await ctx.setOffline(false);
  await p.goto(base + "/app/driver");
  await login(p);
  await p.locator(".work-tabs").getByText("Рейсы").click();
  await p.locator(".ticket").first().waitFor();
  const link = await p
    .locator(".ticket")
    .nth(Number(process.env.MR_TRIP_INDEX || 4))
    .getAttribute("href");
  await p.goto(base + link);
  await p.locator(".person").first().waitFor();
  await p.evaluate(() => navigator.serviceWorker.ready);
  const key = "trip" + link.split("/").at(-1);
  const pending = async (page) =>
    page.evaluate(
      (key) =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open("marshrut");
          req.onsuccess = () => {
            const db = req.result;
            const read = db.transaction("local").objectStore("local").get(key);
            read.onsuccess = () => {
              resolve(read.result?.pending?.map((a) => a.kind));
              db.close();
            };
            read.onerror = reject;
          };
        }),
      key,
    );
  const other = await browser.newPage();
  await other.goto(base + link);
  await login(other);
  await other
    .getByText(/Ведомость на другом устройстве/)
    .first()
    .waitFor();
  assert.equal(await other.locator(".person").count(), 0);
  await other.close();
  await ctx.setOffline(true);
  await p.getByText("На посадке", { exact: true }).click();
  await acceptDecision(p);
  await p
    .getByText(/Не отправлено 1/)
    .first()
    .waitFor();
  await p.close();
  p = await ctx.newPage();
  await p.goto(base + link);
  await p.getByText("Сел", { exact: true }).first().click();
  await acceptDecision(p);
  await p
    .getByText(/Не отправлено 2/)
    .first()
    .waitFor();
  const tab = await ctx.newPage();
  await tab.goto(base + link);
  await tab
    .getByText(/Не отправлено 2/)
    .first()
    .waitFor();
  await tab.getByText("Принять оплату", { exact: true }).first().click();
  await acceptDecision(tab);
  await tab
    .getByText(/Не отправлено 3/)
    .first()
    .waitFor();
  await tab.close();
  await p
    .getByRole("button", { name: "Синхронизировать", exact: true })
    .click();
  await p
    .getByText(/Не отправлено 3/)
    .first()
    .waitFor();
  const before = ["arrive", "board", "paid"];
  assert.deepEqual(await pending(p), before);
  await ctx.clearCookies({ name: "marshrut" });
  const failed = p.waitForResponse(
    (r) => r.url().endsWith("/sync") && [401, 403].includes(r.status()),
  );
  await ctx.setOffline(false);
  await failed;
  await p.waitForFunction(
    () =>
      !document.querySelector(".connection") ||
      document.body.innerText.includes("Войти"),
  );
  await p
    .getByText(/Нет доступа|Войдите|Войти|Истекло|Сеанс/)
    .first()
    .waitFor();
  console.log("after expiration", await pending(p));
  assert.deepEqual(await pending(p), before);
  // Install a newly generated shell over a retained journal, then close
  // all tabs of the previous client so the waiting worker can activate.
  if (process.env.MR_UPDATE_SW === "1") {
    const cache = await p.evaluate(() => caches.keys());
    execFileSync(process.execPath, ["tools/shell.mjs"]);
    await p.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      await reg.update();
    });
    await p.waitForFunction(
      async () => !!(await navigator.serviceWorker.ready).waiting,
    );
    await p.close();
    p = await ctx.newPage();
    await p.goto(base + link);
    await p.waitForFunction(
      async (old) =>
        (await caches.keys()).some((n) => !old.includes(n)) &&
        !(await caches.keys()).some((n) => old.includes(n)),
      cache,
    );
    assert.deepEqual(await pending(p), before);
    console.log("new service worker activated with pending journal");
  } else await p.reload();
  await login(p);
  await p
    .getByRole("button", { name: /Очередь пуста/ })
    .first()
    .waitFor();
  const state = await (
    await p.request.get(
      base + "/api/v1/trips/" + link.split("/").at(-1) + "/manifest",
    )
  ).json();
  assert.equal(state.people.filter((s) => s.paid && s.board).length, 1);
  console.log("same driver replay verified");
} finally {
  await browser.close();
}
