import type { Data } from "./net";

export type Stop = { id: number; time: string; offset: number };
export type Plan = {
  driver: number;
  vehicle: number;
  from: string;
  to: string;
  days: number[];
  except: string[];
  stops: Stop[];
  fares: Record<string, number>;
  edit?: number;
  revision?: string;
};
export const week = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
export const dateKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const shiftDay = (key: string, n: number) =>
  dateKey(Date.parse(key) + n * 86400000);
export const weekday = (key: string) => (new Date(key).getUTCDay() + 6) % 7;
export const labelDay = (key: string) =>
  new Date(key).toLocaleDateString("ru", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
export function monthGrid(key: string, delta = 0) {
  const d = new Date(key);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta, 1);
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta + 1, 1);
  return Array.from({ length: (end - start) / 86400000 }, (_, i) =>
    dateKey(start + i * 86400000),
  );
}
export function plate(v: Data) {
  return (v.plate || v.name.split(" · ")[1] || "")
    .toUpperCase()
    .replace(/\s/g, "");
}
export function groupFleet(vehicles: Data[]) {
  const groups = new Map<string, Data[]>();
  for (const v of [...vehicles].sort((a, b) => b.id - a.id)) {
    const key = plate(v.spec) || "#" + v.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(v);
  }
  return [...groups.values()];
}
export function routeOf(t: Data) {
  return {
    stops: t.stops.map((p: Data) => ({
      id: p.id,
      time: p.at.slice(11, 16),
      offset: (Date.parse(p.at.slice(0, 10)) - Date.parse(t.day)) / 86400000,
    })),
    fares: { ...t.fares },
  };
}
// Keep prices for the same endpoints when a stop is inserted or removed.
export function reorder(s: Plan, order: number[], added?: Stop) {
  const fares: Plan["fares"] = {};
  for (const [pair, price] of Object.entries(s.fares)) {
    const [a, b] = pair.split("-").map((x) => order.indexOf(+x));
    if (a >= 0 && b > a) fares[a + "-" + b] = price;
  }
  return { stops: order.map((i) => (i === -1 ? added! : s.stops[i])), fares };
}
export function salePairs(s: Plan, stops: Data[]) {
  const result = [];
  const names = stops.map((p, i) =>
    stops.some((x, j) => i !== j && x.city === p.city)
      ? p.city + " (" + (i + 1) + " · " + p.address + ")"
      : p.city,
  );
  for (let i = 0; i < stops.length; i++)
    for (let j = i + 1; j < stops.length; j++) {
      if (stops[i].city === stops[j].city) continue;
      const key = i + "-" + j;
      result.push({
        i,
        j,
        key,
        name: names[i] + " → " + names[j],
        price: s.fares[key] || 0,
      });
    }
  return result;
}
export function departureDays(s: Plan, start: string) {
  if (!s.from) return [];
  if (!s.days.length) return [s.from];
  if (!s.to || s.to < s.from) return [];
  // The publisher materialises the next 30 days, including today.
  return Array.from({ length: 30 }, (_, i) => shiftDay(start, i)).filter(
    (day) =>
      day >= s.from &&
      day <= s.to &&
      s.days.includes(weekday(day)) &&
      !s.except.includes(day),
  );
}
export function nextRun(s: Plan, today: string) {
  if (!s.days.length) return s.from;
  if (!s.from || !s.to) return "";
  let next = s.from < today ? today : s.from;
  while (next <= s.to) {
    if (s.days.includes(weekday(next)) && !s.except.includes(next)) return next;
    if (next === s.to) break;
    next = shiftDay(next, 1);
  }
  return "";
}
export function upcomingRuns(
  s: Plan,
  stops: Data[],
  today: string,
  now: number,
) {
  const days = departureDays(s, today);
  const skippedToday =
    !!s.days.length && days[0] === today && instants(s, stops, today)[0] <= now;
  return {
    days: skippedToday ? days.slice(1) : days,
    first: nextRun(s, skippedToday ? shiftDay(today, 1) : today),
    skippedToday,
  };
}
// Convert wall-clock times from the stop directory, independent of device time zone.
const zones = new Map<string, Intl.DateTimeFormat>();
export function instants(s: Plan, stops: Data[], day: string) {
  return s.stops.map((p, i) => {
    const zone = stops[i].zone || "Europe/Astrakhan";
    if (!zones.has(zone))
      zones.set(
        zone,
        new Intl.DateTimeFormat("sv-SE", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }),
      );
    const ms = Date.parse(day + "T" + p.time + ":00Z") + p.offset * 86400000;
    if (!Number.isFinite(ms)) return NaN;
    const local = zones.get(zone)!.format(ms).replace(" ", "T");
    return ms + (ms - Date.parse(local + ":00Z"));
  });
}
export function routeError(s: Plan, stops: Data[], day: string) {
  if (!s.vehicle) return "Выберите автобус.";
  if (stops.some((x) => !x.city)) return "Выберите действующие остановки.";
  if (s.stops.some((p, i) => i && p.id === s.stops[i - 1].id))
    return "Выберите разные соседние остановки.";
  if (
    !new Set(stops.map((x) => x.city)).size ||
    stops.every((x) => x.city === stops[0].city)
  )
    return "В маршруте нужны разные города.";
  const times = instants(s, stops, day);
  if (times.some((x) => !Number.isFinite(x)))
    return "Укажите время на каждой остановке.";
  const invalid = times.findIndex((n, i) => i > 0 && n <= times[i - 1]);
  if (invalid > 0)
    return (
      "Остановка " +
      (invalid + 1) +
      " должна быть позже предыдущей. Проверьте местное время и день."
    );
  return "";
}
export function conflict(
  s: Plan,
  stops: Data[],
  days: string[],
  bus: Data,
  trips: Data[],
) {
  const plateKey = plate(bus);
  const busy = trips.filter(
    (t) =>
      t.driverId === s.driver ||
      t.vehicleId === s.vehicle ||
      (plateKey && plate(t.bus) === plateKey),
  );
  let prior = 0;
  for (const day of days) {
    const times = instants(s, stops, day);
    const start = times[0],
      end = times.at(-1)! + 1800000;
    if (prior > start)
      return (
        labelDay(day) + " · выезды пересекаются. Оставьте 30 минут на оборот."
      );
    const match = busy.find(
      (t) =>
        start < Date.parse(t.stops.at(-1).at) + 1800000 &&
        end > Date.parse(t.stops[0].at),
    );
    if (match)
      return (
        labelDay(day) +
        " · " +
        (match.driverId === s.driver
          ? "у вас уже есть рейс"
          : "автобус занят на рейсе") +
        " № " +
        match.id +
        ". Учтите 30 минут на оборот."
      );
    prior = end;
  }
  return "";
}
