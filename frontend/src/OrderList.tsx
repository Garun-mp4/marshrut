import { WaitLinks, useWaitLinks } from "./Waitlist";
import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Armchair,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleMinus,
  Clock3,
  Search,
  Ticket,
  Tickets,
} from "lucide-react";
import { type Data } from "./net";
import { localDate, rub, stamp, time, TripName } from "./ui";
import { splitOrders, type OrderLeg } from "./currentOrder";
import { Times } from "./Times";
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
  if (order.status === "hold") return "Удержание";
  if (order.status === "waiting") return "На проверке";
  if (active) {
    if (boarded) return order.trip.phase === "road" ? "В пути" : "В салоне";
    if (order.trip.delay) return "Задержка " + order.trip.delay + " мин";
    return seats.some((p) => p.ticket) ? "Билет выдан" : "Подтверждена";
  }
  if (
    order.status === "cancelled" ||
    order.people.every((p: Data) => p.cancelled)
  )
    return "Отменена";
  if (
    order.status === "absent" ||
    order.people.every((p: Data) => p.absent || p.cancelled)
  )
    return "Неявка";
  if (order.people.some((p: Data) => p.returning)) return "Возврат";
  return "Завершена";
}

function TripLink({
  leg,
  featured = false,
  now,
}: {
  leg: OrderLeg;
  featured?: boolean;
  now: number;
}) {
  const { order: o, seats, active } = leg;
  const t = { ...o.trip, a: o.a, b: o.b };
  const issued = seats.some((p) => p.ticket);
  const numbers = (seats.length ? seats : o.people).map((p: Data) => p.seat);
  const status = orderStatus(leg);
  const attention = !active || t.delay > 0;
  return (
    <Link
      className={"journey" + (featured ? " featured" : "")}
      to={"/app/orders/" + o.id}
    >
      <div className={featured ? "pass-route" : "journey-route"}>
        <div className="row journey-date">
          <b>
            <CalendarDays size={16} />
            {departureLabel(leg, now)}
          </b>
          <span className={attention ? "warning" : ""}>
            {attention ? <Clock3 size={14} /> : <CheckCircle2 size={14} />}
            {status}
          </span>
        </div>
        <Times t={t} compact={!featured} />
      </div>
      <div className="row journey-seats">
        <span>
          <Armchair size={18} />
          {numbers.length === 1 ? "Место" : "Места"} № {numbers.join(", ")}
        </span>
        <strong>{rub(o.total)}</strong>
      </div>
      <div className="row journey-foot">
        <small>
          {t.carrier}
          {o.code && " · " + o.code}
        </small>
        <b>
          {active ? (issued ? "Открыть билет" : "Открыть бронь") : "Подробнее"}
          <ChevronRight size={17} />
        </b>
      </div>
    </Link>
  );
}

function HistoryItem({ leg }: { leg: OrderLeg }) {
  const { order: o } = leg;
  const t = { ...o.trip, a: o.a, b: o.b },
    from = t.stops[o.a],
    to = t.stops[o.b];
  const status = orderStatus(leg),
    complete = status === "Завершена";
  const date = localDate(from, t.delay),
    arrival = localDate(to, t.delay);
  const seats = o.people.filter((p: Data) => !p.cancelled && !p.absent);
  return (
    <Link
      className="past-trip"
      to={"/app/orders/" + o.id}
      state={{ list: "history" }}
    >
      <div className="row past-date">
        <b>{date}</b>
        <span className={complete ? "" : "cancelled"}>
          {complete ? <CheckCircle2 size={15} /> : <CircleMinus size={15} />}
          {status}
        </span>
      </div>
      <div className="row">
        <h3>
          <TripName t={t} />
        </h3>
        <ChevronRight size={20} />
      </div>
      <small>
        {time(from, t.delay)} – {time(to, t.delay)}
        {date !== arrival && ", " + arrival}
        {seats.length > 0 &&
          " · " +
            (seats.length === 1 ? "Место" : "Места") +
            " № " +
            seats.map((p: Data) => p.seat).join(", ")}
      </small>
      <div className="row past-foot">
        <small>
          {t.carrier}
          {o.code && " · " + o.code}
        </small>
        {o.total > 0 && <b>{rub(o.total)}</b>}
      </div>
    </Link>
  );
}

function History({ items }: { items: OrderLeg[] }) {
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
          <HistoryItem leg={leg} key={leg.order.id} />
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
        <History items={history} />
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
