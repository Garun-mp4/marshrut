import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

export function fixture(n) {
  const number =
    typeof n === "number" ? "7000000000" + n : n.replace(/^\+/, "");
  assert(/^7\d{10}$/.test(number) && process.env.MR_FIXTURES === "1");
  const file = join(process.env.MR_LOCAL, "login-" + number + ".json");
  if (!existsSync(file))
    execFileSync(process.env.MR_PY, [
      "../backend/manage.py",
      "fixture_login",
      number,
    ]);
  return JSON.parse(readFileSync(file, "utf8"));
}
export async function signIn(p, n) {
  const { email, password } = fixture(n);
  await p.getByLabel("Электронная почта", { exact: true }).fill(email);
  await p.getByLabel("Пароль", { exact: true }).fill(password);
  const done = p.waitForResponse((r) => r.url().endsWith("/auth/login"));
  await p.locator("form.auth-form button[type=submit]").click();
  assert.equal((await done).status(), 200);
}
