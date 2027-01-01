import { WaitLinks, useWaitLinks } from "./Waitlist";
import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Armchair,
  ChevronRight,
  Clock3,
  Search,
  Ticket,
  Tickets,
} from "lucide-react";
import { type Data } from "./net";
import { localDate, rub, stamp, time, TripName } from "./ui";
import { splitOrders, type OrderLeg } from "./currentOrder";
import { tripDuration } from "./Times";
import { Tag } from "./design/controls";
import { ReplyLinks } from "./ReplyLinks";
import "./orderList.css";

function departureLabel({ order, departure }: OrderLeg, now: number) {
  const origin = order.trip.stops[order.a];
  const format = new Intl.DateTimeFormat("ru", {
    timeZone: origin.zone,
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const day = format.format(departure);
  const label =
    day === format.format(now)
      ? "Сегодня"
      : day === format.format(now + 86400000)
        ? "Завтра"
        : "";
  return label ? label + ", " + localDate(origin, order.trip.delay) : day;
}

function orderStatus({ order, boarded, active, seats }: OrderLeg) {
  if (order.awaiting) return <Tag state="pending">Ожидает оплаты</Tag>;
  if (order.status === "hold") return <Tag state="pending">Удержание</Tag>;
  if (order.status === "waiting") return <Tag state="pending" />;
  if (active) {
    if (boarded)
      return (
        <Tag state="active">
          {order.trip.phase === "road" ? "В пути" : "В салоне"}
        </Tag>
      );
    if (order.trip.delay)
      return <Tag state="pending">Задержка {order.trip.delay} мин</Tag>;
    return (
      <Tag state="active">
        {order.online
          ? "Оплачено"
          : seats.some((p) => p.ticket)
            ? "Билет выдан"
            : "Подтверждена"}
      </Tag>
    );
  }
  if (
    order.status === "cancelled" ||
    order.people.every((p: Data) => p.cancelled)
  )
    return <Tag state="rejected">Отменена</Tag>;
  if (
    order.status === "absent" ||
    order.people.every((p: Data) => p.absent || p.cancelled)
  )
    return <Tag state="rejected">Неявка</Tag>;
  if (order.people.some((p: Data) => p.returning))
    return <Tag state="pending">Возврат</Tag>;
  return <Tag state="done">Завершена</Tag>;
}

function TripLink({
  leg,
  featured = false,
  archived = false,
  now,
}: {
  leg: OrderLeg;
  featured?: boolean;
  archived?: boolean;
  now: number;
}) {
  const { order: o, seats, active } = leg;
  const t = { ...o.trip, a: o.a, b: o.b };
  const from = t.stops[t.a],
    to = t.stops[t.b];
  const date = localDate(from, t.delay),
    arrival = localDate(to, t.delay);
  const passengers = archived
    ? o.people.filter((p: Data) => !p.cancelled && !p.absent)
    : seats.length
      ? seats
      : o.people;
  const action = active
    ? seats.some((p) => p.ticket)
      ? "Открыть билет"
      : "Открыть бронь"
    : archived && o.code
      ? null
      : "Подробнее";
  return (
    <Link
      className={
        "trip-pass " +
        (archived ? "past-trip" : featured ? "journey featured" : "journey")
      }
      to={"/app/orders/" + o.id}
      state={archived ? { list: "history" } : undefined}
    >
      <div className="trip-pass-body">
        <div className="row trip-pass-date">
          <b>{archived ? date : departureLabel(leg, now)}</b>
          {orderStatus(leg)}
        </div>
        <h3>
          <TripName t={t} />
        </h3>
        <small className="trip-pass-time">
          <Clock3 size={16} aria-hidden />
          <span>
            {time(from, t.delay)} – {time(to, t.delay)}
            {date !== arrival && (
              <span className="arrival-day">, {arrival}</span>
            )}
          </span>
          {!archived && <span>· {tripDuration(from, to)}</span>}
        </small>
        {featured && (
          <small className="trip-pass-stops">
            <span>{from.address}</span>
            <span>→ {to.address}</span>
          </small>
        )}
        <small>{t.carrier}</small>
        {(passengers.length > 0 || o.total > 0) && (
          <div className="row trip-pass-fare">
            {passengers.length > 0 && (
              <span>
                <Armchair size={17} aria-hidden />
                {passengers.length === 1 ? "Место" : "Места"} №{" "}
                {passengers.map((p: Data) => p.seat).join(", ")}
              </span>
            )}
            {(!archived || o.total > 0) && <strong>{rub(o.total)}</strong>}
          </div>
        )}
      </div>
      <div className="trip-stub">
        <Ticket size={24} aria-hidden />
        {o.code && (
          <div className="trip-stub-code">
            <small>Код брони</small>
            <b>{o.code}</b>
          </div>
        )}
        <span className="trip-stub-action">
          {action}
          <ChevronRight size={19} aria-hidden />
        </span>
      </div>
    </Link>
  );
}

function History({ items, now }: { items: OrderLeg[]; now: number }) {
  const groups = new Map<string, OrderLeg[]>();
  for (const leg of items) {
    const { trip, a } = leg.order;
    const month = new Date(leg.departure).toLocaleDateString("ru", {
      month: "long",
      year: "numeric",
      timeZone: trip.stops[a].zone,
    });
    if (!groups.has(month)) groups.set(month, []);
    groups.get(month)!.push(leg);
  }
  return Array.from(groups, ([title, legs]) => (
    <section className="trip-month" key={title}>
      <h2>{title}</h2>
      <div>
        {legs.map((leg) => (
          <TripLink leg={leg} archived now={now} key={leg.order.id} />
        ))}
      </div>
    </section>
  ));
}

export function OrderList({
  orders,
  replies,
  cachedAt,
}: {
  orders: Data[];
  replies?: Data[];
  cachedAt?: number;
}) {
  const [params] = useSearchParams();
  const now = Date.now();
  const { active, pending, history } = splitOrders(orders, now);
  const { waiting, past } = useWaitLinks(!cachedAt);
  const count = active.length + pending.length + waiting.length;
  const archived = params.get("view") === "history";
  const empty = archived ? !(history.length + past.length) : !count;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [archived]);
  return (
    <div className="order-list">
      <div className="row order-title">
        <h1>Мои поездки</h1>
        {(!empty || (archived && count > 0)) && (
          <Link to="/app">
            <Search size={17} />
            Найти рейс
          </Link>
        )}
      </div>
      <nav aria-label="Разделы поездок" className="order-sections">
        <Link
          to="/app/orders"
          replace
          aria-current={!archived ? "page" : undefined}
        >
          Активные <span>{count}</span>
        </Link>
        <Link
          to="?view=history"
          replace
          aria-current={archived ? "page" : undefined}
        >
          История <span>{history.length + past.length}</span>
        </Link>
      </nav>
      {!cachedAt && <WaitLinks items={archived ? past : waiting} />}
      {cachedAt && <small>Сохранённая копия · {stamp(cachedAt)}</small>}
      {!archived && !cachedAt && (
        <ReplyLinks orders={replies ?? active.map((leg) => leg.order)} />
      )}
      {empty ? (
        <div className="panel order-empty">
          <Tickets size={36} />
          <h2>{archived ? "История пока пуста" : "Активных поездок нет"}</h2>
          <p>
            {archived
              ? "Здесь появятся завершённые и отменённые поездки."
              : "Выберите рейс, чтобы забронировать место."}
          </p>
          {archived && count > 0 ? (
            <Link className="btn" replace to="/app/orders">
              К активным поездкам
            </Link>
          ) : (
            <Link className="btn" to="/app">
              Найти рейс <ChevronRight size={16} />
            </Link>
          )}
        </div>
      ) : archived ? (
        <History items={history} now={now} />
      ) : (
        <>
          {active.map((leg, i) => (
            <TripLink
              key={leg.order.id}
              leg={leg}
              featured={i === 0}
              now={now}
            />
          ))}
          {pending.length > 0 && (
            <h2 className="processing">
              <Ticket size={19} />В обработке
            </h2>
          )}
          {pending.map((leg) => (
            <TripLink key={leg.order.id} leg={leg} now={now} />
          ))}
        </>
      )}
    </div>
  );
}
