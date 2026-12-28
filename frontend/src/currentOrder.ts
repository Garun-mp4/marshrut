import type { Data } from "./net";

export function currentOrder(orders: Data[], now = Date.now()) {
  const candidates = [];
  for (const order of orders) {
    const { trip, a, b, status, people } = order;
    if (status !== "confirmed" || trip.phase === "done") continue;
    const delay = (trip.delay || 0) * 60000;
    const departure = Date.parse(trip.stops[a].at) + delay;
    const arrival = Date.parse(trip.stops[b].at) + delay;
    if (!(arrival > now)) continue;
    const seats = people.filter(
      (p: Data) =>
        p.active && !p.cancelled && !p.returning && !p.absent && !p.exit,
    );
    if (!seats.length) continue;
    const boarded = seats.some((p: Data) => p.board);
    candidates.push({ order, seats, departure, boarded });
  }
  return candidates.sort(
    (a, b) =>
      Number(b.boarded) - Number(a.boarded) || a.departure - b.departure,
  )[0];
}
