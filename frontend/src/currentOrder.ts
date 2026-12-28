import type { Data } from "./net";

export function needsReply(p: Data) {
  return !!(
    p.active &&
    !p.cancelled &&
    !p.returning &&
    !p.absent &&
    !p.exit &&
    (p.needsReply ||
      (p.offer?.decision === "pending" &&
        p.offer.new &&
        (p.mine || p.unclaimed)))
  );
}

export function orderLeg(order: Data, now: number) {
  const { trip, a, b, status, people } = order;
  const delay = (trip.delay || 0) * 60000;
  const departure = Date.parse(trip.stops[a].at) + delay;
  const arrival = Date.parse(trip.stops[b].at) + delay;
  const seats = (people as Data[]).filter(
    (p) => p.active && !p.cancelled && !p.returning && !p.absent && !p.exit,
  );
  const boarded = seats.some((p) => p.board);
  const finished = trip.phase === "done" || (arrival <= now && !boarded);
  const active = status === "confirmed" && !finished && seats.length > 0;
  return { order, seats, departure, arrival, active, boarded, finished };
}
export type OrderLeg = ReturnType<typeof orderLeg>;

function byDeparture(a: OrderLeg, b: OrderLeg) {
  return Number(b.boarded) - Number(a.boarded) || a.departure - b.departure;
}

export function currentOrder(orders: Data[], now = Date.now()) {
  const candidates = orders
    .map((o) => orderLeg(o, now))
    .filter((leg) => leg.active);
  return candidates.sort(byDeparture)[0];
}

export function splitOrders(orders: Data[], now = Date.now()) {
  const active: OrderLeg[] = [],
    pending: OrderLeg[] = [],
    history: OrderLeg[] = [];
  for (const order of orders) {
    if (
      order.status === "expired" ||
      (order.status === "cancelled" && !order.code)
    )
      continue;
    const leg = orderLeg(order, now);
    if (leg.active) active.push(leg);
    else if (order.status === "hold" || order.status === "waiting") {
      if (!leg.finished && (!order.expires || Date.parse(order.expires) > now))
        pending.push(leg);
    } else if (
      order.status === "confirmed" &&
      order.people.some((p: Data) => p.returning)
    )
      pending.push(leg);
    else history.push(leg);
  }
  return {
    active: active.sort(byDeparture),
    pending: pending.sort(byDeparture),
    history: history.sort((a, b) => b.departure - a.departure),
  };
}
