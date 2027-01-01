import type { Data } from "./net";
import { phase, time } from "./ui";

export const states: Data = {
  hold: "Удержание",
  waiting: "Проверяем бронь",
  confirmed: "Бронь подтверждена",
  expired: "Срок истёк",
  cancelled: "Отменено",
  absent: "Неявка",
};

function ticketStop(stop: Data, delay: number) {
  const date = new Date(Date.parse(stop.at) + delay * 60000);
  return {
    city: String(stop.city),
    address: String(stop.address),
    landmark: stop.landmark as string | undefined,
    coords: stop.coords as string | undefined,
    day: date.toLocaleDateString("ru", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: stop.zone,
    }),
    time: time(stop, delay),
  };
}

function ticketSeat(p: Data, confirmed: boolean, done: boolean) {
  const active =
    confirmed &&
    p.active &&
    !p.cancelled &&
    !p.returning &&
    !p.absent &&
    !p.exit &&
    !done;
  const status = p.cancelled
    ? "Отменено"
    : p.returning
      ? "Ожидает возврата"
      : p.absent
        ? "Неявка"
        : p.exit || done
          ? "Поездка завершена"
          : p.board
            ? "В салоне"
            : p.coming
              ? "Поездка подтверждена"
              : "";
  const bags =
    [
      p.hand && "Ручная кладь",
      p.bags > 0 && "Чемодан до 10\u00a0кг\u00a0×\u00a0" + p.bags,
      p.large > 0 && "Чемодан до 20\u00a0кг\u00a0×\u00a0" + p.large,
    ]
      .filter(Boolean)
      .join(" · ") || "Без багажа";
  return {
    id: p.id,
    seat: p.seat,
    fare: p.fare as number,
    paid: !!p.paid,
    bags,
    status,
    active: !!active,
    code: p.code as string,
    ticket: p.ticket
      ? "Билет перевозчика · " + p.ticket + (p.cancelled ? " · возвращён" : "")
      : "",
  };
}

export function ticketData(o: Data, cachedAt?: number) {
  const t = o.trip,
    delay = t.delay || 0;
  const from = ticketStop(t.stops[o.a], delay),
    to = ticketStop(t.stops[o.b], delay);
  const confirmed = o.status === "confirmed",
    done = t.phase === "done";
  const seats = (o.people as Data[]).map((p) => ticketSeat(p, confirmed, done));
  const due = (o.people as Data[]).reduce(
    (sum, p) =>
      sum +
      (p.active && !p.paid && !p.returning && !p.cancelled && !p.absent
        ? p.fare
        : 0),
    0,
  );
  const active = seats.some((p) => p.active);
  const state =
    confirmed && done
      ? "Рейс завершён"
      : confirmed && !active
        ? o.people.some((p: Data) => p.returning)
          ? "Ожидает возврата"
          : o.people.some((p: Data) => p.exit)
            ? "Поездка завершена"
            : "Нет действующих мест"
        : states[o.status];
  return {
    from,
    to,
    seats,
    state,
    active,
    online: !!o.checkout?.paid,
    due: o.checkout?.paid ? o.total : due,
    total: o.total,
    code: o.code,
    confirmed,
    timing: delay && !done ? "Задержка " + delay + " мин" : phase[t.phase],
    bus: t.bus.name,
    driver: t.driver,
    carrier: t.carrier,
    contact: t.contact,
    cachedAt,
    demo: !!t.demo,
    notice: "Время местное для каждой остановки. Код брони не заменяет билет.",
  };
}
export type TicketData = ReturnType<typeof ticketData>;
export type TicketSeat = TicketData["seats"][number];
