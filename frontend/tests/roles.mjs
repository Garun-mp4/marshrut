// Last exercise on a disposable demo. Revokes a driver in company 2.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { randomUUID } from "node:crypto";
const base = process.env.MR_BASE;
assert(/^http:\/\/localhost:\d+$/.test(base) && !base.endsWith(":5173"));
const b = await chromium.launch();
const api = base + "/api/v1/";
async function sign(role, path) {
  const p = await b.newPage({ viewport: { width: 390, height: 780 } });
  p.setDefaultTimeout(12500);
  await p.goto(base + "/app/" + path);
  await p.getByLabel("Выбрать демоаккаунт").selectOption("+7000000000" + role);
  await p.getByText("Получить код", { exact: true }).click();
  await p
    .getByLabel("Код из СМС")
    .fill((await p.getByText(/Код в симуляторе/).innerText()).slice(-6));
  await p.getByLabel(/PIN/).fill("2718");
  const done = p.waitForResponse((r) => r.url() === api + "auth/verify");
  await p.locator("form button").first().click();
  await done;
  return p;
}
async function post(p, name, data, status = 200) {
  const csrf = (await p.context().cookies(base)).find(
    (c) => c.name === "mr_csrf",
  ).value;
  const r = await p.request.post(api + name, {
    data,
    headers: { "X-CSRFToken": csrf, "Idempotency-Key": randomUUID() },
  });
  assert.equal(r.status(), status, name);
  return r.json();
}
try {
  const one = await sign(4, "company/1"),
    two = await sign(9, "company/2"),
    driver = await sign(7, "driver");
  await driver.locator(".ticket").first().waitFor();
  const link = await driver.locator(".ticket").nth(1).getAttribute("href");
  const profile = await (await driver.request.get(api + "me")).json();
  const staff = (
    await (await two.request.get(api + "company?id=2")).json()
  ).members.find((x) => x.user_id === profile.id);
  await post(two, "company/editor", {
    id: staff.id,
    carrier: 2,
    editor: false,
  });
  assert.equal((await driver.request.get(api + "company?id=1")).status(), 403);
  await driver.goto(base + "/app/company/1");
  await driver.getByText(/Проверьте сеть и доступ/).waitFor();
  for (const role of ["driver", "dispatch"]) {
    const { token } = await post(one, "invite", {
      role,
      phone: profile.phone,
      carrier: 1,
      editor: role === "driver",
    });
    await driver.goto(base + "/app/invite#" + token);
    await driver.getByText("Принять приглашение", { exact: true }).waitFor();
    assert.equal(await driver.getByLabel("Номер документа").count(), 0);
    await driver.getByText("Принять приглашение", { exact: true }).click();
    await driver.locator(".decision-accept").click();
    await driver
      .getByText(role === "driver" ? /Поздравляем/ : /Приглашение принято/)
      .waitFor();
    await post(driver, "accept", { token }, 409);
  }
  await driver.goto(base + "/app/driver/cab/garage?carrier=1");
  const selector = driver.getByRole("combobox", {
    name: "Перевозчик",
    exact: true,
  });
  await driver.getByText("Добавить автобус", { exact: true }).waitFor();
  assert.equal(await selector.inputValue(), "1");
  await selector.selectOption("2");
  await driver.getByText("Назначенные машины", { exact: true }).waitFor();
  assert.equal(
    await driver.getByText("Добавить автобус", { exact: true }).count(),
    0,
  );
  await driver.goBack();
  await driver.getByText("Добавить автобус", { exact: true }).waitFor();
  assert.equal(await selector.inputValue(), "1");
  const modes = driver.getByLabel("Режим приложения").filter({ visible: true });
  await modes.selectOption("/app/company/1");
  await driver.getByRole("heading", { name: "Диспетчерская" }).waitFor();
  await driver.goto(base + link);
  await driver.locator(".person").first().waitFor();
  await post(two, "company/revoke", { carrier: 2, id: staff.id });
  await driver.getByText("Нет доступа", { exact: false }).first().waitFor();
  assert.equal(await driver.locator(".person").count(), 0);
  assert.equal(
    (
      await driver.request.get(
        api + "trips/" + link.split("/").at(-1) + "/manifest",
      )
    ).status(),
    403,
  );
  assert.equal((await driver.request.get(api + "company?id=1")).status(), 200);
  console.log(
    "roles: two companies, one-use invites, editor, direct URL and live revocation OK",
  );
} finally {
  await b.close();
}
