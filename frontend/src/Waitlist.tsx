import { Empty } from "./Entry";
import { useState, useContext, useEffect } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { Clock3 } from "lucide-react";
import { type Data } from "./net";
import {
  useData,
  useAction,
  Session,
  Field,
  Tick,
  Wait,
  time,
  localDate,
  rub,
} from "./ui";
import { leftSeconds } from "./features";
import { Booking, adjacent } from "./Passenger";

const status: Data = {
  queued: "В листе ожидания",
  offered: "Есть предложение",
  ended: "Ожидание завершено",
  removed: "Заявка снята",
  accepted: "Оформление завершено",
};
export function useWaitLinks(active: boolean) {
  const u = useContext(Session);
  const q = useData(u.id && active ? "waitlist" : "", 8000);
  const list: Data[] =
    q.data?.user === u.id && Array.isArray(q.data?.items) ? q.data.items : [];
  return {
    waiting: list
      .filter((r) => ["queued", "offered"].includes(r.state))
      .sort(
        (a, b) => Number(b.state === "offered") - Number(a.state === "offered"),
      ),
    past: list.filter((r) => ["removed", "ended"].includes(r.state)),
  };
}
export function WaitLinks({ items }: { items: Data[] }) {
  return (
    <>
      {items.map((r) => (
        <Link className="reply-link" key={r.id} to={"/app/waitlist/" + r.id}>
          <Clock3 />
          <span>
            <strong>{status[r.state]}</strong>
            {r.route}
            <small>
              {localDate({ at: r.departure, zone: r.zone })} · пассажиров{" "}
              {r.count}
              {r.together ? " · рядом" : ""}
            </small>
          </span>
          ›
        </Link>
      ))}
    </>
  );
}
export function Waitlist() {
  const { id } = useParams(),
    u = useContext(Session),
    [params] = useSearchParams();
  const q = useData(id ? "waitlist?id=" + id : "", 5000);
  const r = q.data?.user === u.id ? q.data?.items?.[0] : null;
  const trip = r?.trip || Number(params.get("trip")),
    pair = r ? r.a + "-" + r.b : params.get("pair");
  const validTrip =
    Number.isSafeInteger(trip) && trip > 0 && /^\d+-\d+$/.test(pair || "");
  const avail = useData(
    validTrip ? "trips/" + trip + "/availability?pair=" + pair : "",
    5000,
  );
  const t = avail.data?.items?.[0];
  const nav = useNavigate();
  const [editing, set] = useState(false);
  const [elapsed, tick] = useState(Date.now());
  const offer = r?.offer;
  useEffect(() => {
    if (!offer?.until) return;
    tick(Date.now());
    const h = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(h);
  }, [offer?.until]);
  const a = useAction();
  if (!id && !validTrip)
    return (
      <Empty icon={Clock3} title="Выберите рейс для ожидания">
        <p>Откройте лист ожидания у нужного рейса или проверьте свои заявки.</p>
        <Link className="btn" to="/app">
          Найти рейс
        </Link>
        <Link to="/app/orders">Мои поездки</Link>
      </Empty>
    );
  if (id && !r)
    return q.isError || q.data ? (
      <Empty icon={Clock3} title="Не удалось открыть заявку">
        <p>Убедитесь, что вошли под нужным номером.</p>
        <button onClick={() => q.refetch()}>Повторить</button>
        <Link to="/app/orders">Мои поездки</Link>
      </Empty>
    ) : (
      <Wait q={q} />
    );
  if (!id && !avail.data) return <Wait q={avail} />;
  const remaining = offer
    ? leftSeconds(
        offer.until,
        Date.parse(q.data!.now),
        Math.max(0, elapsed - q.dataUpdatedAt),
      )
    : 0;
  const start = r ? { at: r.departure, zone: r.zone } : t?.stops[t.a];
  const summary = start
    ? (r?.route || start.city + " → " + t.stops[t.b].city) +
      " · " +
      localDate(start, r ? 0 : t.delay) +
      " " +
      time(start, r ? 0 : t.delay)
    : "";
  const live = r?.state === "offered" && remaining > 0;
  if (params.has("checkout") && offer?.accepted && live && t && !t.error)
    return (
      <Booking
        key={offer.id}
        items={[t]}
        offer={{
          ...offer,
          expires: offer.until,
          offset: Date.parse(q.data!.now) - q.dataUpdatedAt,
        }}
      />
    );
  const route = t
    ? "/app/trip/" +
      t.id +
      "?pair=" +
      pair +
      "&count=" +
      (r?.count || params.get("count") || 1)
    : "/app";
  const form = !r || (editing && r.state === "queued");
  return (
    <div className="narrow service stack">
      <Link to={id ? "/app/orders" : "/app"}>
        ‹ {id ? "Мои поездки" : "Найти рейс"}
      </Link>
      <h1>
        {form
          ? "Лист ожидания"
          : live
            ? "Места для вас"
            : r.state === "offered"
              ? "Срок истёк"
              : status[r.state]}
      </h1>
      {summary && (
        <section className="panel stack">
          <h3>
            {summary.split(" · ")[0]}
            <br />
            {summary.split(" · ").slice(1).join(" · ")}
          </h3>
          <small>
            {r?.stop || start.address} →{" "}
            {r?.destination || t?.stops[t.b].address} · местное время
          </small>
          {r && !form && (
            <div>
              Пассажиров · {r.count}
              {r.together ? " · места рядом" : ""}
              <small>
                {r.bags || r.large
                  ? [
                      r.bags && "До 10 кг × " + r.bags,
                      r.large && "До 20 кг × " + r.large,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : "Без багажа"}
              </small>
            </div>
          )}
          {r?.state === "offered" && !live && (
            <p>
              Время вышло. Места больше не удерживаются. После обновления можно
              записаться снова.
            </p>
          )}
          {live && (
            <>
              <h2>
                № {offer.numbers.join(", ")} · {rub(offer.total)}
              </h2>
              {offer.total !== r.estimate && (
                <p>
                  Тариф изменился · {rub(r.estimate)} → {rub(offer.total)}
                </p>
              )}
              <b role="timer">
                Осталось {Math.floor(remaining / 60)}:
                {String(remaining % 60).padStart(2, "0")}
              </b>
              <small>
                До{" "}
                {new Date(offer.until).toLocaleString("ru", {
                  timeZone: r.zone,
                })}{" "}
                по месту посадки. Билет появится после оплаты.
              </small>
              {t && !t.error && !q.isError && !q.isPaused ? (
                <button
                  disabled={a.busy}
                  onClick={() =>
                    offer.accepted
                      ? nav("?checkout=1")
                      : a.run(
                          "waitlist",
                          { action: "accept", id: r.id, trip },
                          () => nav("?checkout=1"),
                          "",
                        )
                  }
                >
                  Перейти к оформлению
                </button>
              ) : (
                <p>{t?.error || "Проверяем доступность и связь…"}</p>
              )}
              <button
                className="plain"
                disabled={a.busy}
                onClick={() =>
                  a.run("waitlist", {
                    action: "decline",
                    id: r.id,
                    trip,
                    summary:
                      summary +
                      " · № " +
                      offer.numbers.join(", ") +
                      " · " +
                      rub(offer.total),
                  })
                }
              >
                Отказаться от предложения
              </button>
            </>
          )}
          {r?.state === "queued" && !form && (
            <>
              <b>Ориентировочно {rub(r.estimate)}</b>
              <small>
                Ждём подходящие места. Если они появятся, пришлём предложение.
                До подтверждения билет не оформлен.
              </small>
              <button className="soft" onClick={() => set(true)}>
                Изменить заявку
              </button>
              <button
                className="plain"
                onClick={() =>
                  a.run("waitlist", {
                    id: r.id,
                    trip,
                    action: "cancel",
                    summary: summary + " · пассажиров " + r.count,
                  })
                }
              >
                Снять заявку
              </button>
            </>
          )}
          {r?.reason && <p>{r.reason}</p>}
          {r?.state === "accepted" && (
            <Link to={"/app/orders/" + offer.id}>К заказу</Link>
          )}
          {r && !live && !["queued", "accepted"].includes(r.state) && (
            <>
              <Link to={route}>Проверить свободные места</Link>
              {t && !t.error && (
                <Link
                  to={
                    "/app/waitlist?trip=" +
                    trip +
                    "&pair=" +
                    pair +
                    "&count=" +
                    r.count +
                    "&together=" +
                    Number(r.together) +
                    "&bags=" +
                    r.bags +
                    "&large=" +
                    r.large
                  }
                >
                  Записаться заново в конец очереди
                </Link>
              )}
            </>
          )}
          {a.feedback}
        </section>
      )}
      {form &&
        (!avail.data ? (
          <Wait q={avail} />
        ) : !t || t.error ? (
          <p>{t?.error || "Выезд недоступен. Выберите другой рейс."}</p>
        ) : (
          <RequestForm
            key={r?.id || trip}
            t={t}
            r={r}
            summary={summary}
            cancel={() => set(false)}
            done={(x: Data) => {
              set(false);
              nav("/app/waitlist/" + x.id, { replace: true });
            }}
          />
        ))}
    </div>
  );
}
function RequestForm({ t, r, done, cancel, summary }: any) {
  const [p] = useSearchParams(),
    a = useAction();
  const [count, C] = useState<number>(r?.count || Number(p.get("count")) || 1);
  const [together, T] = useState<boolean>(
    r?.together ?? p.get("together") === "1",
  );
  const [bags, B] = useState<number>(r?.bags || Number(p.get("bags")));
  const [large, L] = useState<number>(r?.large || Number(p.get("large")));
  const units = bags + 2 * large,
    estimate = t.price * count + t.bus.bagPrice * units;
  const consecutive = count > 1 && together;
  const available =
    (consecutive ? adjacent(t, count).length : t.free) >= count &&
    units <= (t.space ?? 0);
  const possible =
    Number.isInteger(count) &&
    count >= 1 &&
    count <= Math.min(t.bus.limit || 16, t.bus.quota.length) &&
    units <= Math.min(t.bus.units, t.bus.mass / 10000) &&
    (!consecutive ||
      adjacent(
        {
          ...t,
          taken: Object.fromEntries(
            t.bus.rows
              .flat()
              .filter((n: number) => !t.bus.quota.includes(n))
              .map((n: number) => [n, true]),
          ),
        },
        count,
      ).length);
  return (
    <section className="panel stack">
      <Field
        label="Пассажиры"
        options={Array.from(
          { length: Math.min(t.bus.limit || 16, t.bus.quota.length) },
          (_, i) => i + 1,
        )}
        value={count}
        on={(v: string) => C(+v)}
      />
      {count > 1 && (
        <Tick value={together} on={T}>
          Только рядом, без прохода
        </Tick>
      )}
      <div className="row">
        <Field
          label="Багаж до 10 кг"
          value={bags}
          on={B}
          type="number"
          min={0}
          max={4 * count}
        />
        <Field
          label="До 20 кг"
          value={large}
          on={L}
          type="number"
          min={0}
          max={4 * count}
        />
      </div>
      <b>Ориентировочно {rub(estimate)}</b>
      <small>
        На ответ — до 5 минут, затем до 10 минут на оформление и оплату, пока
        открыта продажа. Группу не разделяем. Приоритет по времени среди
        подходящих заявок. Ожидание бесплатно.
      </small>
      {r && <p>Изменение перенесёт заявку в конец очереди.</p>}
      {a.feedback}
      {r &&
      count === r.count &&
      consecutive === r.together &&
      bags === r.bags &&
      large === r.large ? (
        <small>Измените число пассажиров, соседство мест или багаж.</small>
      ) : possible && available ? (
        <Link
          to={
            "/app/trip/" + t.id + "?pair=" + t.a + "-" + t.b + "&count=" + count
          }
        >
          Есть места · выбрать
        </Link>
      ) : !possible ||
        [bags, large].some(
          (x) => x < 0 || x > count * 4 || !Number.isInteger(x),
        ) ? (
        <p className="alert">Набор не подходит. Проверьте группу и багаж.</p>
      ) : (
        <button
          disabled={a.busy}
          onClick={() =>
            a.run(
              "waitlist",
              {
                action: r ? "edit" : "join",
                id: r?.id,
                trip: t.id,
                rev: t.rev,
                a: t.a,
                b: t.b,
                count,
                together: consecutive,
                bags,
                large,
                estimate,
                summary:
                  summary +
                  " · пассажиров " +
                  count +
                  (consecutive ? " рядом" : "") +
                  " · до 10 кг × " +
                  bags +
                  ", до 20 кг × " +
                  large +
                  " · " +
                  rub(estimate),
              },
              done,
              "",
            )
          }
        >
          {r ? "Изменить заявку" : "Встать в очередь"}
        </button>
      )}
      {r && (
        <button className="plain" onClick={cancel}>
          Назад
        </button>
      )}
    </section>
  );
}
