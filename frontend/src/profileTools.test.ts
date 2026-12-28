import { it, expect } from "vitest";
import { username, validName, phoneLabel, yearsLabel } from "./profileTools";
it("normalizes pasted Telegram names and links", () => {
  for (const raw of [
    "@demo_test",
    " https://t.me/demo_test/ ",
    "t.me/demo_test?foo=bar",
    "demo_test",
  ])
    expect(username(raw)).toBe("demo_test");
  for (const raw of [
    "https://example.com/a",
    "bad link",
    "проверка",
    "1234",
    "a".repeat(33),
  ])
    expect(validName(username(raw))).toBe(false);
});
it("formats phone and driving experience", () => {
  expect(phoneLabel("70000000002")).toBe("+7 000 000-00-02");
  expect([0, 1, 2, 11, 21, 32, 80].map(yearsLabel)).toEqual([
    "Меньше года",
    "1 год",
    "2 года",
    "11 лет",
    "21 год",
    "32 года",
    "80 лет",
  ]);
});
