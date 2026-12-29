import type { Data } from "../net";
export const rub = (n: number) => (n / 100).toLocaleString("ru") + " ₽";
export const date = (s: string) =>
  new Date(s).toLocaleDateString("ru", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
export const localDate = (s: Data, delay = 0) =>
  new Date(Date.parse(s.at) + delay * 60000).toLocaleDateString("ru", {
    day: "numeric",
    month: "long",
    timeZone: s.zone,
  });
export const today = (n = 0) =>
  new Date(Date.now() + n * 86400000 + 14400000).toISOString().slice(0, 10);
export const time = (s: Data, delay = 0) =>
  new Date(Date.parse(s.at) + delay * 60000).toLocaleTimeString("ru", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: s.zone,
  });
// The journal can search a thousand timestamps on each keystroke.
const stampFormat = new Intl.DateTimeFormat("ru", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
export function stamp(s: string | number) {
  const value = new Date(s);
  return Number.isNaN(value.getTime()) ? "—" : stampFormat.format(value);
}
