import { it, expect } from "vitest";
import {
  type Plan,
  groupFleet,
  instants,
  routeError,
  routeOf,
  reorder,
  monthGrid,
  weekday,
  departureDays,
  nextRun,
  conflict,
  salePairs,
  upcomingRuns,
} from "./planning";

const plan: Plan = {
  vehicle: 6,
  driver: 5,
  from: "2031-01-01",
  to: "2031-02-02",
  days: [0, 2],
  except: ["2031-01-06"],
  fares: { "0-1": 145000 },
  stops: [
    { id: 1, time: "09:30", offset: 0 },
    { id: 2, time: "13:20", offset: 0 },
  ],
};
const stops = [
  { city: "Астрахань", zone: "Europe/Astrakhan" },
  { city: "Кизляр", zone: "Europe/Moscow" },
];
it("группирует версии по нормализованному номеру, сохраняя каждую схему", () => {
  const groups = groupFleet([
    { id: 1, spec: { name: "Стандарт · М100РТ" } },
    { id: 6, spec: { plate: "м 100 рт" } },
    { id: 2, spec: { name: "Стандарт · М110РТ" } },
  ]);
  expect(groups.map((versions) => versions.map((v) => v.id))).toEqual([
    [6, 1],
    [2],
  ]);
});
it("сохраняет цену только для прежних пар остановок", () => {
  const insert = reorder(plan, [0, -1, 1], { id: 3, time: "11:00", offset: 0 });
  expect(insert.fares).toEqual({ "0-2": 145000 });
  const next = { ...plan, ...insert, fares: { ...insert.fares, "0-1": 70000 } };
  expect(reorder(next, [0, 2]).fares).toEqual(plan.fares);
  expect(salePairs(next, [...stops, stops[1]]).map((p) => p.key)).toEqual([
    "0-1",
    "0-2",
  ]);
});
it("проверяет день, текущий месяц, исключения и 30-дневное окно", () => {
  expect(monthGrid("2032-01-31", 1)).toHaveLength(29);
  expect(monthGrid(plan.from, -1)[0]).toBe("2030-12-01");
  expect(weekday(plan.from)).toBe(2);
  expect(departureDays(plan, plan.from)).toEqual([
    "2031-01-01",
    "2031-01-08",
    "2031-01-13",
    "2031-01-15",
    "2031-01-20",
    "2031-01-22",
    "2031-01-27",
    "2031-01-29",
  ]);
  expect(nextRun(plan, "2031-01-02")).toBe("2031-01-08");
  expect(nextRun({ ...plan, to: "2031-01-06" }, "2031-01-02")).toBe("");
  expect(departureDays({ ...plan, days: [] }, plan.from)).toEqual([plan.from]);
});
it("пропускает отправление в прошлом только у повторов и не расширяет окно", () => {
  const time = Date.parse("2031-01-01T05:30:00Z");
  const runs = upcomingRuns(plan, stops, plan.from, time);
  expect(runs.skippedToday).toBe(true);
  expect(runs.first).toBe("2031-01-08");
  expect(runs.days).toEqual(departureDays(plan, plan.from).slice(1));
  expect(
    upcomingRuns({ ...plan, to: plan.from }, stops, plan.from, time).first,
  ).toBe("");
  expect(
    upcomingRuns({ ...plan, days: [] }, stops, plan.from, time).skippedToday,
  ).toBe(false);
  expect(upcomingRuns(plan, stops, plan.from, time - 1).first).toBe(plan.from);
});
it("считает местное время остановок и перенос на следующие сутки", () => {
  const times = instants(plan, stops, plan.from);
  expect((times[1] - times[0]) / 60000).toBe(290);
  const night = routeOf({
    day: plan.from,
    stops: [
      { id: 1, at: "2031-01-01T23:30:00+04:00" },
      { id: 2, at: "2031-01-02T02:10:00+03:00" },
    ],
    fares: plan.fares,
  });
  expect(night.stops[1].offset).toBe(1);
  expect(routeError({ ...plan, ...night }, stops, plan.from)).toBe("");
  night.stops[1].offset = 0;
  expect(routeError({ ...plan, ...night }, stops, plan.from)).toMatch(
    /должна быть позже/,
  );
});
it("обнаруживает занятость водителя и другой версии автобуса с оборотом ровно 30 минут", () => {
  const bus = { plate: "М100РТ" };
  const t = {
    id: 4,
    driverId: 8,
    vehicleId: 1,
    bus: { name: "Стандарт · м100рт" },
    stops: [{ at: "2031-01-01T02:00:00Z" }, { at: "2031-01-01T05:01:00Z" }],
  };
  const overlaps = (ride: typeof t) =>
    conflict(plan, stops, [plan.from], bus, [ride]);
  expect(overlaps(t)).toContain("автобус занят");
  expect(overlaps({ ...t, driverId: 5, bus: { name: "Другой" } })).toContain(
    "у вас уже есть рейс",
  );
  t.stops[1].at = "2031-01-01T05:00:00Z";
  expect(overlaps(t)).toBe("");
});
