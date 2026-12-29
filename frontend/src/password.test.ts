import { expect, it } from "vitest";
import { generate, rules, strong } from "./design/password";
import cases from "../../backend/core/password_cases.json";
it("использует те же правила Unicode и исключения, что сервер", () => {
  for (const [value, expected] of cases)
    expect(rules(String(value)).valid, String(value)).toBe(expected);
});
it("требует 15 символов и устойчивость к угадыванию", async () => {
  expect(await strong("Бор1-полёт xyZ")).toBe(false);
  expect(await strong("Бор1-полёт xyZ!")).toBe(true);
  for (const weak of [
    "Маяк1-Маяк1-Маяк1-",
    "Abcdefghijk123456!",
    "Password123456789$",
  ])
    expect(await strong(weak)).toBe(false);
});
it("создаёт разные надёжные пароли", async () => {
  const set = new Set();
  for (let i = 0; i < 16; i++) {
    const value = await generate();
    expect(value.length).toBe(20);
    expect(rules(value).valid && (await strong(value))).toBe(true);
    set.add(value);
  }
  expect(set.size).toBe(16);
});
