import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Button, Panel, Tick, time, localDate, rub, Field } from "./design";
import { useAction } from "./ui";
import { luggage } from "./BookingReview";
import type { Data } from "./net";

const refunds: Record<string, string> = {
  review: "На рассмотрении",
  denied: "Отказано",
  superseded: "Заменён полным возвратом",
  done: "Возвращено",
  unknown: "Проверяем возврат",
  failed: "Возврат задержан, нужна сверка",
  unfunded: "Возврат задержан, ждём пополнения",
};

export function Refunds({ o, offline }: { o: Data; offline: boolean }) {
  const c = o.checkout;
  const [ids, set] = useState<number[]>([]);
  const [why, reason] = useState("");
  const [exception, special] = useState(false);
  const chosen: Data[] = (c.quotes || []).filter((i: Data) =>
    ids.includes(i.id),
  );
  const amount = chosen.reduce(
    (n, i) => n + (exception ? i.fare : i.amount),
    0,
  );
  const fee = chosen.reduce((n, i) => n + i.fare, 0) - amount;
  const manual = exception || chosen.some((i) => i.manual);
  const a = useAction({
    label:
      "Места " + chosen.map((i) => i.seat).join(", ") + " · " + rub(amount),
  });
  if (!o.owner) return <small>Оформить возврат может покупатель заказа.</small>;
  if (!c.refunds.length && !c.quotes.length) return null;
  return (
    <Panel>
      <h2>Возвраты</h2>
      {c.refunds.map((r: Data) => (
        <div key={r.id} role="status">
          <b>
            {refunds[r.status] || "Возврат в обработке"} · {rub(r.amount)}
          </b>
          <small>
            {r.numbers?.length
              ? "Места " + r.numbers.join(", ")
              : "Весь платёж"}{" "}
            {r.reason}
          </small>
        </div>
      ))}
      {!!c.quotes.length && !offline && (
        <details>
          <summary>Вернуть билет</summary>
          <div className="stack">
            {c.quotes.map((p: Data) => (
              <Tick
                key={p.id}
                value={ids.includes(p.id)}
                on={(v) =>
                  set(v ? [...ids, p.id] : ids.filter((i) => i !== p.id))
                }
              >
                Место № {p.seat} · {rub(p.fare)} с учётом багажа
              </Tick>
            ))}
            {!!chosen.length && (
              <>
                <Tick value={exception} on={special}>
                  Запросить полный возврат по особой причине
                </Tick>
                {exception && (
                  <small>
                    Например, вам не предоставили место. Сотрудник проверит
                    основание. До решения билет сохраняет текущий статус.
                  </small>
                )}
                <strong>
                  {manual ? "Предварительно к возврату" : "К возврату"} ·{" "}
                  {rub(amount)}
                </strong>
                <small>
                  Удержание · {rub(fee)}.{" "}
                  {manual
                    ? "Сотрудник проверит основание и сумму. При опоздании обратитесь в течение 3 часов, при болезни или несчастном случае — в течение 3 суток."
                    : "После принятия возврата выбранные билеты перестанут действовать."}
                </small>
                {manual && (
                  <Field
                    label="Причина обращения"
                    value={why}
                    maxLength={400}
                    on={reason}
                  />
                )}
                <Button
                  disabled={manual && !why.trim()}
                  pending={a.busy}
                  onClick={() =>
                    a.run(
                      "orders/" + o.id + "/refunds",
                      {
                        seats: chosen.map((i) => i.id),
                        amount,
                        manual,
                        exception,
                        reason: why,
                      },
                      () => {
                        set([]);
                        special(false);
                        reason("");
                      },
                      "Заявка принята",
                    )
                  }
                >
                  {manual ? "Отправить обращение" : "Вернуть " + rub(amount)}
                </Button>
              </>
            )}
            {a.feedback}
          </div>
        </details>
      )}
    </Panel>
  );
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
  const a = useAction({ hold: true });
  const c = o.checkout,
    t = o.trip,
    from = t.stops[o.a];
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const h = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(h);
  }, []);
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
  const checking = ["queued", "open", "capture", "unknown", "waiting"].includes(
    c.status,
  );
  const active = o.status === "hold" && seconds > 0;
  const pay = (decline = false) =>
    a.run(
      "orders/" + o.id + "/payments",
      { amount: c.price, decline },
      undefined,
      "",
    );
  useEffect(() => {
    if (
      !offline &&
      active &&
      c.link &&
      sessionStorage.mrGateway !== String(c.attempt)
    ) {
      sessionStorage.mrGateway = String(c.attempt);
      window.location.assign(c.link);
    }
  }, [c.link, c.attempt, offline, active]);
  return (
    <div className="stack">
      <Link to="/app/orders">Мои поездки</Link>
      <Panel>
        <small>Тестовая оплата · реальные деньги не списываются</small>
        <h1>
          {from.city} → {t.stops[o.b].city}
        </h1>
        <b>
          {localDate(from, t.delay)} · {time(from, t.delay)} по месту посадки
        </b>
        <small>
          {from.address} · {t.carrier}
        </small>
        {o.people.map((p: Data) => (
          <div className="row" key={p.id}>
            <div>
              <b>
                Место № {p.seat} · {p.name}
              </b>
              <small>{luggage(p)}</small>
            </div>
            <b>{rub(p.fare)}</b>
          </div>
        ))}
        <h2>Итого · {rub(c.price)}</h2>
        {offline ? (
          <p role="alert">
            Нет связи. Подключитесь, чтобы проверить статус оплаты.
          </p>
        ) : (
          <>
            <p role="status">
              {o.status === "waiting"
                ? "Ждём ответ устройства водителя до 60 секунд"
                : checking
                  ? "Проверяем оплату"
                  : !active
                    ? o.status === "expired"
                      ? "Срок оформления истёк"
                      : "Заказ отменён"
                    : c.status === "failed"
                      ? "Оплата не прошла. Можно повторить."
                      : "Ожидает оплаты"}
            </p>
            {active && !["capture", "unknown"].includes(c.status) && (
              <>
                <b>
                  Осталось {Math.floor(seconds / 60)}:
                  {String(seconds % 60).padStart(2, "0")}
                </b>
                <small>
                  Возврат с багажом за 2 часа и раньше — 95%, позже до
                  отправления — 85%. После отправления обращение рассмотрит
                  перевозчик.
                </small>
                {c.link && (
                  <a href={c.link} className="btn" rel="noreferrer">
                    Продолжить оплату
                  </a>
                )}
                {!checking &&
                  (c.canPay ? (
                    <>
                      <Button pending={a.busy} onClick={() => pay()}>
                        Оплатить {rub(c.price)}
                      </Button>
                      {c.mode === "local" && (
                        <Button
                          variant="plain"
                          disabled={a.busy}
                          onClick={() => pay(true)}
                        >
                          Проверить отказ банка
                        </Button>
                      )}
                    </>
                  ) : (
                    <p role="alert">
                      {c.paused
                        ? "Онлайн-продажи приостановлены"
                        : "Тестовый магазин не подключён"}
                    </p>
                  ))}
                <Button
                  variant="plain"
                  disabled={a.busy}
                  onClick={() =>
                    a.run("orders/" + o.id + "/cancel", {
                      seatId: o.first,
                      reason: "Отказ от оформления",
                    })
                  }
                >
                  Отменить заказ
                </Button>
              </>
            )}
            {a.feedback}
          </>
        )}
      </Panel>
      <Refunds o={o} offline={offline} />
    </div>
  );
}
