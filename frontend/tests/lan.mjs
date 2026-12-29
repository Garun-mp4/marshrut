import assert from "node:assert/strict";
import { networkInterfaces } from "node:os";

const ip = process.argv[2];
assert(
  Object.values(networkInterfaces())
    .flat()
    .some(
      (entry) =>
        entry.family === "IPv4" && !entry.internal && entry.address === ip,
    ),
  "Укажите IPv4 локального сетевого интерфейса",
);
const base = "http://" + ip + ":5173";
const me = await fetch(base + "/api/v1/me");
assert.equal(me.status, 200);
const token = me.headers.get("set-cookie")?.match(/mr_csrf=([^;]+)/)?.[1];
assert(token);

// Empty input reaches registration validation without creating an account or sending mail.
async function register(origin, csrf) {
  return fetch(base + "/api/v1/auth/register", {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: "mr_csrf=" + token,
      "X-CSRFToken": csrf,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
}
const invalid = await register(base, token);
assert.equal(invalid.status, 400);
assert((await invalid.json()).error);
assert.equal((await register(base, "")).status, 403);
assert.equal((await register(base + "0", token)).status, 403);
assert.equal((await register("http://example.invalid", token)).status, 403);
console.log("LAN registration validation and CSRF checks OK");
