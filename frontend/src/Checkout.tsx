import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import {
  Armchair,
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  FlaskConical,
  Timer,
} from "lucide-react";
import { Button, Panel, Tag, time, localDate, rub } from "./design";
import "./checkout.css";
import { useAction } from "./ui";
import { luggage } from "./BookingReview";
import { Refunds } from "./Refunds";
import type { Data } from "./net";

function Passengers({ o }: { o: Data }) {
  const people: Data[] = o.people;
  const group = people.length > 1;
  return (
    <Panel className="payment-details" aria-label="Данные поездки">
      {group && <h2>Пассажиры · {people.length}</h2>}
      <ul className="payment-people">
        {people.map((p, index) => (
          <li key={p.id}>
            <div>
              <b>
                {p.name || (group ? "Пассажир " + (index + 1) : "Пассажир")}
              </b>
              <small>
                {luggage(p)
                  .split(" · ")
                  .map((item) => (
                    <span key={item}>{item}</span>
                  ))}
              </small>
            </div>
            <div className="checkout-seats">
              <b>
                <Armchair size={18} aria-hidden />
                Место № {p.seat}
              </b>
              {group && <strong>{rub(p.fare)}</strong>}
            </div>
          </li>
        ))}
      </ul>
      <dl className="payment-summary">
        <div>
          <dt>Посадка</dt>
          <dd>{o.trip.stops[o.a].address}</dd>
        </div>
        <div>
          <dt>Перевозчик</dt>
          <dd>{o.trip.carrier}</dd>
        </div>
        <div>
          <dt>{group ? "Итого" : "Стоимость"}</dt>
          <dd>{rub(o.checkout.price)}</dd>
        </div>
      </dl>
    </Panel>
  );
}

function ReturnTerms({
  from,
  delay,
  group,
}: {
  from: Data;
  delay: number;
  group: boolean;
}) {
  const cutoff = delay - 120;
  const day = localDate(from, cutoff);
  return (
    <>
      <h2>Возврат {group ? "билетов" : "билета"}</h2>
      {delay > 60 ? (
        <p>Из-за задержки больше часа можно вернуть 100% стоимости.</p>
      ) : (
        <div className="payment-rates">
          <div>
            <strong>95%</strong>
            <small>
              До {time(from, cutoff)}
              {day !== localDate(from, delay) && " " + day} включительно
            </small>
          </div>
          <div>
            <strong>85%</strong>
            <small>Затем до отправления</small>
          </div>
        </div>
      )}
      <small>
        После отправления — через перевозчика.
        {group && " Покупатель может вернуть отдельные билеты."}
      </small>
    </>
  );
}

function paymentState(o: Data, offline: boolean, seconds: number) {
  const c = o.checkout;
  if (offline)
    return {
      status: "Нет связи. Подключитесь, чтобы проверить статус оплаты.",
      error: true,
    };
  if (c.status === "reversed")
    return { status: "Билеты не выданы. Оформлен возврат.", error: true };
  if (o.status === "waiting")
    return { status: "Ждём ответ устройства водителя до 60 секунд" };
  if (o.status === "cancelled") return { status: "Заказ отменён" };
  if (["capture", "unknown", "waiting", "queued"].includes(c.status))
    return { status: "Проверяем оплату" };
  if (o.status !== "hold" || !seconds)
    return { status: "Срок оформления истёк" };
  if (c.status === "open")
    return {
      status: c.link ? "Ожидает оплаты" : "Проверяем оплату",
      editable: true,
      link: c.link,
    };
  if (c.status && c.status !== "failed") return { status: "Проверяем оплату" };
  if (!c.canPay)
    return {
      status: c.paused
        ? "Онлайн-продажи приостановлены"
        : "Тестовый магазин не подключён",
      error: true,
      editable: true,
    };
  const failed = c.status === "failed";
  return {
    status: failed ? "Оплата не прошла. Можно повторить." : "Ожидает оплаты",
    error: failed,
    editable: true,
    canPay: true,
  };
}

export function Checkout({
  o,
  offline,
  updated,
}: {
  o: Data;
  offline: boolean;
  updated: number;
}) {
  const c = o.checkout,
    t = o.trip,
    from = t.stops[o.a],
    to = t.stops[o.b],
    delay = t.delay ?? 0;
  const group = o.people.length > 1;
  const a = useAction({
    hold: true,
    label:
      (group ? "Места № " : "Место № ") +
      o.people.map((p: Data) => p.seat).join(", ") +
      " · " +
      rub(c.price),
  });
  const payment = useRef<HTMLDivElement>(null);
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (offline || o.status !== "hold") return;
    const h = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(h);
  }, [offline, o.status]);
  const seconds =
    Math.max(
      0,
      Math.ceil(
        (Date.parse(o.expires) -
          Date.parse(c.now) -
          Math.max(0, now - updated)) /
          1000,
      ),
    ) || 0;
  const { status, error, editable, canPay, link } = paymentState(
    o,
    offline,
    seconds,
  );
  const simulate = canPay && c.mode === "local";
  const pay = (decline = false) => {
    if (decline) payment.current?.scrollIntoView({ block: "nearest" });
    return a.run(
      "orders/" + o.id + "/payments",
      { amount: c.price, decline },
      undefined,
      "",
    );
  };
  useEffect(() => {
    if (a.error || o.status === "cancelled") {
      payment.current?.scrollIntoView({ block: "nearest" });
    }
  }, [a.error, o.status]);
  useEffect(() => {
    if (link && sessionStorage.mrGateway !== String(c.attempt)) {
      sessionStorage.mrGateway = String(c.attempt);
      window.location.assign(link);
    }
  }, [link, c.attempt]);
  return (
    <div className="payment-page">
      <div className="payment-nav">
        <Link to="/app/orders">
          <ChevronLeft size={20} aria-hidden />
          Мои поездки
        </Link>
        <small>
          <FlaskConical size={15} aria-hidden />
          Тестовая оплата без списания
        </small>
      </div>
      <Panel className="payment-trip">
        <h1
          aria-label={from.city + " → " + to.city}
          className={
            from.city.length + to.city.length > 19
              ? "payment-long-route"
              : undefined
          }
        >
          <span>{from.city}</span>
          <ArrowRight aria-hidden size="0.9em" />
          <span>{to.city}</span>
        </h1>
        <div className="payment-date">
          <b>
            <CalendarDays size={20} aria-hidden />
            {localDate(from, delay)} · {time(from, delay)}
          </b>
          <small>по месту посадки</small>
          {delay > 0 && (
            <small className="payment-delay">Задержка {delay} мин</small>
          )}
        </div>
        <div className="checkout-fare" ref={payment}>
          <div className="payment-state" role="status">
            <Tag key={status} state={error ? "failed" : "pending"}>
              {status}
            </Tag>
          </div>
          {editable && (
            <span
              role="timer"
              aria-label="Осталось на оплату"
              className="payment-timer"
            >
              <Timer size={19} aria-hidden />
              <span>Осталось</span>
              <b>
                {Math.floor(seconds / 60)}:
                {String(seconds % 60).padStart(2, "0")}
              </b>
            </span>
          )}
          {link && (
            <a className="btn full payment-main" href={link} rel="noreferrer">
              Продолжить оплату
            </a>
          )}
          {canPay && (
            <Button
              className="full payment-main"
              pending={a.busy}
              onClick={() => pay()}
            >
              Оплатить {rub(c.price)}
            </Button>
          )}
          {a.feedback}
        </div>
      </Panel>
      <Passengers o={o} />
      {editable && (
        <Panel className="payment-terms">
          <ReturnTerms from={from} delay={delay} group={group} />
          <div className="payment-actions">
            <Button
              variant="plain"
              disabled={a.busy}
              onClick={() =>
                a.run(
                  "orders/" + o.id + "/cancel",
                  { seatId: o.first, reason: "Отказ от оформления" },
                  undefined,
                  "",
                )
              }
            >
              Отменить заказ
            </Button>
            {simulate && (
              <Button
                variant="plain"
                disabled={a.busy}
                onClick={() => pay(true)}
              >
                Проверить отказ банка
              </Button>
            )}
          </div>
        </Panel>
      )}
      <Refunds o={o} offline={offline} />
    </div>
  );
}
