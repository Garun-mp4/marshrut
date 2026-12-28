import { expect, it } from "vitest";
import { calendarEntry, nextSearch, leavesAfter } from "./itinerary";
import { needsReply, orderLeg } from "./currentOrder";
const now = Date.parse("2030-12-31T15:00:00Z");
const order = {
  id: "abc",
  a: 0,
  b: 1,
  trip: {
    delay: 60,
    phase: "road",
    carrier: "Пример",
    stops: [
      {
        city: "Астрахань",
        address: "Первая, 1",
        landmark: "Зал; второй\nвход",
        zone: "Europe/Astrakhan",
        at: "2030-12-31T16:00:00Z",
      },
      {
        city: "Кизляр",
        address: "Площадь, 2",
        zone: "Europe/Moscow",
        at: "2030-12-31T20:30:00Z",
      },
    ],
  },
  status: "confirmed",
  people: [
    { seat: 1, active: true, code: "123456" },
    { seat: 2, active: true, returning: true },
    { seat: 3, active: true, code: "654321" },
  ],
};
it("экспортирует сдвиг в UTC без личных кодов и соблюдает границы строк", () => {
  const ics = calendarEntry(order, now);
  for (const line of ics.split("\r\n"))
    expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  const full = ics.replace(/\r\n /g, "");
  expect(full).toContain("DTSTART:20301231T170000Z");
  expect(full).toContain("DTEND:20301231T213000Z");
  expect(full).toContain("Места · 1\\, 3");
  expect(full).toContain("Зал\\; второй\\nвход");
  expect(full).not.toMatch(/123456|654321/);
});
it("возвращает из города прибытия после полуночи и учитывает задержку", () => {
  const query = new URL(nextSearch(order, true, now), "https://example.test")
    .searchParams;
  expect(query.get("from")).toBe("Кизляр");
  expect(query.get("count")).toBe("2");
  expect(query.get("date")).toBe("2031-01-01");
  const after = Number(query.get("after"));
  const trip = { a: 0, stops: [order.trip.stops[1]] };
  expect(leavesAfter({ ...trip, delay: 60 }, after)).toBe(false);
  expect(leavesAfter({ ...trip, delay: 61 }, after)).toBe(true);
  expect(nextSearch(order, false, now)).not.toContain("after=");
});
it("не отправляет пассажира в историю посреди поездки", () => {
  const aboard = { ...order, people: [{ active: true, board: true }] };
  expect(orderLeg(aboard, now + 86400000).active).toBe(true);
  expect(
    orderLeg({ ...aboard, trip: { ...order.trip, phase: "done" } }, now).active,
  ).toBe(false);
});
it("показывает запрос только тому, кто может ответить", () => {
  const offer = { active: true, offer: { decision: "pending", new: 7 } };
  expect(needsReply(offer)).toBe(false);
  expect(needsReply({ ...offer, mine: true })).toBe(true);
  expect(needsReply({ ...offer, unclaimed: true })).toBe(true);
  expect(needsReply({ ...offer, active: false, needsReply: true })).toBe(false);
});
