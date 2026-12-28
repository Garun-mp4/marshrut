import { expect, it } from "vitest";
import { dayGroups, leftSeconds, pennies, queuedMoney } from "./features";
import { decisionFor } from "./decisions";

it("отличает отсутствие факта от нуля и считает копейки", () => {
  expect(pennies("")).toBeUndefined();
  expect(pennies("0")).toBe(0);
  expect(pennies("2400,01")).toBe(240001);
  expect(pennies("-1.2")).toBe(-120);
  expect(pennies("1,001")).toBeUndefined();
  expect(
    queuedMoney([
      {
        people: [{ id: 1, fare: 150000 }],
        pending: [
          { kind: "paid", amount: 150000 },
          { kind: "undo", field: "paid", seatId: 1 },
        ],
      },
    ]),
  ).toEqual({ count: 2, delta: 0 });
});
it("таймер предложения не зависит от часового пояса устройства", () => {
  const end = "2027-01-01T00:03:00+04:00";
  expect(leftSeconds(end, Date.parse("2026-12-31T19:58:00Z"), 1000)).toBe(299);
  expect(leftSeconds(end, Date.parse(end), 3000)).toBe(0);
  expect(decisionFor("waitlist", { action: "decline" })?.danger).toBe(true);
});
it("разделяет дни и требует подтверждения только массового прочтения", () => {
  expect(
    dayGroups([
      { at: "2027-01-01T00:01" },
      { at: "2026-12-31T23:59" },
      { at: "2026-12-31T23:58" },
    ]),
  ).toEqual([true, true, false]);
  expect(decisionFor("notices/read", { id: 1 })).toBeNull();
  expect(decisionFor("notices/read", { snapshot: "x" })?.accept).toBe(
    "Прочитать все",
  );
  expect(decisionFor("shifts", { action: "void" })?.message).toContain(
    "Возврата денег не будет",
  );
});
