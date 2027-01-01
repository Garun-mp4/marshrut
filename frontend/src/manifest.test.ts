import { expect, it } from "vitest";
import { manifestRows, findPeople } from "./manifest";

const person = {
  seat: 7,
  code: "123ABD",
  status: "confirmed",
  fare: 140000,
  a: 0,
  b: 1,
  id: 3,
};
const arrival = { ...person, board: true, units: 1 };
const next = { ...person, a: 1, b: 2, id: 12, code: "AA8B7F" };
const stop = (people: object[]) =>
  manifestRows({ state: { phase: "arrived", index: 1 }, people });

it("отличает соседние брони и учитывает выдачу багажа после выхода", () => {
  const rows = stop([next, arrival]);
  expect(rows.stop).toEqual([arrival, next]);
  expect(rows.remaining).toHaveLength(2);
  expect(rows.occupied.has(7)).toBe(true);
  const after = stop([next, { ...arrival, exit: true }]);
  expect(after.occupied.size).toBe(0);
  expect(after.aboard).toHaveLength(0);
  expect(after.remaining).toHaveLength(2);
  expect(after.amount).toBe(140000);
  expect(
    stop([
      { ...next, board: true },
      { ...arrival, exit: true, bag: true },
    ]).remaining,
  ).toEqual([]);
});

it("ищет точный номер и фрагмент кода по всему рейсу", () => {
  const rows = stop([
    next,
    arrival,
    { ...next, id: 15, seat: 17, code: "91CCFD", ticket: "Т-91CCFD" },
  ]);
  expect(findPeople(rows.all, "№ 7")).toHaveLength(2);
  expect(findPeople(rows.all, " 123ab")).toEqual([arrival]);
  expect(findPeople(rows.all, "т-91")).toHaveLength(1);
});

it("не включает черновики, возврат, блокировки и уже оплаченные места в долг", () => {
  const list = stop([
    arrival,
    { ...next, paid: true, board: true },
    { ...next, status: "block" },
    { ...next, status: "hold" },
    { ...next, absent: true },
    { ...next, returning: true },
    { ...next, status: "waiting" },
  ]);
  expect(list.all).toHaveLength(5);
  expect(list.amount).toBe(140000);
  expect(list.due).toEqual([arrival]);
  expect(stop([{ ...next, dispute: true }]).remaining).toHaveLength(0);
});

it("не включает онлайн-билет в долг водителю даже при неполной отметке", () => {
  const cash = { ...arrival, id: 8, seat: 8, fare: 80000 };
  const rows = stop([{ ...arrival, online: true }, cash]);
  expect(rows.due).toEqual([cash]);
  expect(rows.amount).toBe(80000);
});
