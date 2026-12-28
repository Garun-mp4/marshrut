import type { Data } from "./net";
import { orderLeg } from "./currentOrder";

function isoDay(instant: number, timeZone: string) {
  return new Date(instant).toLocaleDateString("sv-SE", { timeZone });
}
export function nextSearch(o: Data, reverse: boolean, now = Date.now()) {
  const leg = orderLeg(o, now);
  const start = o.trip.stops[reverse ? o.b : o.a];
  const end = o.trip.stops[reverse ? o.a : o.b];
  const after = reverse && leg.arrival > now ? leg.arrival : 0;
  const count =
    leg.seats.length ||
    o.people.filter((p: Data) => !p.cancelled && !p.absent).length ||
    1;
  return (
    "/app?" +
    new URLSearchParams({
      from: start.city,
      to: end.city,
      date: isoDay(after || now, start.zone),
      count: String(Math.min(8, count)),
      ...(after ? { after: String(after), zone: start.zone } : {}),
    })
  );
}

export function leavesAfter(t: Data, after: number) {
  return Date.parse(t.stops[t.a].at) + (t.delay || 0) * 60000 > after;
}

export function returnTime(after: number, zone: string | null) {
  if (!after || !zone) return "";
  try {
    return new Date(after).toLocaleString("ru", {
      timeZone: zone,
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    // An old or hand-edited URL may not have a supported time zone.
    return "";
  }
}

const utc = (time: number) =>
  new Date(time)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const escapeText = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n?|\n/g, "\\n")
    .replace(/[,;]/g, "\\$&");

// Fold long lines at UTF-8 character boundaries, including the continuation space.
function fold(line: string) {
  const encoder = new TextEncoder();
  let bytes = 0,
    result = "";
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    bytes += size;
    result += char;
  }
  return result;
}

export function calendarEntry(o: Data, now = Date.now()) {
  const { departure, arrival, seats } = orderLeg(o, now);
  const from = o.trip.stops[o.a],
    to = o.trip.stops[o.b];
  const note = [
    o.trip.carrier,
    from.landmark,
    "Места · " + seats.map((p) => p.seat).join(", "),
    "Прибытие · " + to.city + ", " + to.address,
    "Расписание может измениться. Проверьте билет перед поездкой.",
  ]
    .filter(Boolean)
    .join("\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MARSHRUT//Trips//RU",
    "BEGIN:VEVENT",
    "UID:" + escapeText(String(o.id)) + "@marshrut.local",
    "DTSTAMP:" + utc(now),
    "DTSTART:" + utc(departure),
    "DTEND:" + utc(arrival),
    "SUMMARY:" + escapeText("Автобус · " + from.city + " → " + to.city),
    "LOCATION:" + escapeText(from.city + ", " + from.address),
    "DESCRIPTION:" + escapeText(note),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}
