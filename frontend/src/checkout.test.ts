import { expect, it } from "vitest";
import { currentOrder } from "./currentOrder";
import {
  initialisePeople,
  parseBirth,
  displayBirth,
  travellerErrors,
} from "./traveller";

it("проверяет даты и корректно показывает сохранённую дату", () => {
  expect(displayBirth(parseBirth("29022000"))).toBe("29.02.2000");
  expect(parseBirth("29.02.2000")).toBe("2000-02-29");
  expect(parseBirth("0102")).toBe("01.02");
  for (const birth of ["2001-02-29", "1899-12-31", "2030-01-02", "01.03", ""])
    expect(travellerErrors({ birth }, "2030-01-01").birth).toBeTruthy();
  expect(
    travellerErrors({ birth: "2000-02-29" }, "2030-01-01").birth,
  ).toBeUndefined();
});

it("при смене мест сохраняет данные за креслом и не дублирует профиль", () => {
  const profile = { name: "Иван Примеров" };
  const previous = initialisePeople([{ seat: 2 }, { seat: 3 }], [], profile);
  expect(previous[1].name).toBeUndefined();
  const next = initialisePeople([{ seat: 1 }, { seat: 2 }], previous, profile);
  expect(next[0].self).toBe(false);
  expect(next[0].name).toBeUndefined();
  expect(next[1]).toEqual(previous[0]);
  expect(travellerErrors(next[0], "2030-01-01").consent).toBeTruthy();
  expect(travellerErrors({ token: "ready" }, "2030-01-01")).toEqual({});
});

const now = Date.parse("2030-01-01T10:00Z");
function booking(hour: number, delay = 0) {
  return {
    a: 1,
    b: 2,
    status: "confirmed",
    trip: {
      phase: "ready",
      delay,
      stops: [8, hour, hour + 2].map((h) => ({
        at: new Date(now + (h - 10) * 3600000).toISOString(),
      })),
    },
    people: [{ active: true, seat: 2 }],
  };
}
it("учитывает задержку на остановке пассажира и отдаёт приоритет посадке", () => {
  const early = booking(11, 120),
    later = booking(12);
  expect(currentOrder([early, later], now)?.order).toBe(later);
  const aboard = { ...early, people: [{ active: true, board: true }] };
  expect(currentOrder([later, aboard], now)?.order).toBe(aboard);
});

it("исключает завершённые поездки, отмены и недействующие места", () => {
  const order = booking(11);
  const inactive = [
    { active: false },
    ...["returning", "absent", "cancelled", "exit"].map((key) => ({
      active: true,
      [key]: true,
    })),
  ];
  expect(
    currentOrder(
      [
        booking(7),
        { ...order, status: "hold" },
        { ...order, status: "cancelled" },
        { ...order, trip: { ...order.trip, phase: "done" } },
        { ...order, people: inactive },
      ],
      now,
    ),
  ).toBeUndefined();
  expect(
    currentOrder([{ ...order, people: [...inactive, ...order.people] }], now)
      ?.seats,
  ).toEqual(order.people);
});
