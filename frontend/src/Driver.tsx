import { useDecision } from "./Decision";
import { useState, useEffect, useCallback, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import {
  RefreshCw,
  WifiOff,
  CheckCircle2,
  Phone,
  ArrowRight,
} from "lucide-react";
import {
  type Data,
  api,
  cached,
  queue,
  sync,
  db,
  projection,
  discardConflict,
} from "./net";
import {
  Field,
  Cabin,
  Title,
  TripName,
  useData,
  Wait,
  phase,
  time,
  localDate,
  stamp,
  rub,
  Feedback,
  useAction,
} from "./ui";

export function Driver({
  carrier,
  details,
}: {
  carrier?: number;
  details?: boolean;
}) {
  const { id } = useParams(),
    q = useData(id ? "" : "driver", 10000);
  if (id)
    return (
      <div className="narrow">
        <Title back="/app/driver">Ведомость</Title>
        <Manifest key={id} id={+id} />
      </div>
    );
  return (
    <div className="narrow">
      <Title small="Водитель">Мои рейсы</Title>
      {!q.data ? (
        <Wait q={q} />
      ) : q.data.some((t: Data) => !carrier || t.company === carrier) ? (
        q.data
          .filter((t: Data) => !carrier || t.company === carrier)
          .map((t: Data) => (
            <Link
              key={t.id}
              className="panel stack ticket"
              to={"/app/driver/" + t.id}
            >
              <small>
                {localDate(t.stops[0], t.delay)} · {time(t.stops[0], t.delay)} ·{" "}
                {phase[t.phase]}
              </small>
              <h2>
                <TripName t={t} />
              </h2>
              <span>
                {t.bus.name} <ArrowRight />
              </span>
              {details && (
                <small>
                  {t.stops.map((x: Data) => x.city).join(" → ")} · от{" "}
                  {rub(Math.min(...(Object.values(t.fares) as number[])))}
                </small>
              )}
            </Link>
          ))
      ) : (
        <p>Нет назначенных рейсов</p>
      )}
    </div>
  );
}
export function Manifest({ id, dispatch = false }: any) {
  const decide = useDecision();
  const client = useQueryClient();
  const shared = useData(dispatch ? "trips/" + id + "/manifest" : "");
  const [copy, M] = useState<Data>(),
    [error, E] = useState(""),
    [notice, N] = useState(""),
    [phone, P] = useState(false),
    [busy, B] = useState(false),
    [rejected, R] = useState(""),
    active = useRef(false),
    [online, O] = useState(navigator.onLine);
  const m = dispatch ? shared.data : copy;
  const reload = useCallback(async () => {
    if (active.current) return false;
    active.current = true;
    O(navigator.onLine);
    try {
      if (!dispatch) {
        const saved = await cached(id);
        M(saved);
      }
      if (!navigator.onLine) return false;
      const x = dispatch
        ? await client.fetchQuery({
            queryKey: ["trips/" + id + "/manifest"],
            queryFn: () => api("trips/" + id + "/manifest"),
          })
        : await sync(id);
      if (!dispatch) M(x);
      E("");
      R("");
      if (!dispatch && x.state.phase === "done" && !x.pending.length)
        await (await db).delete("local", "trip" + id);
      return true;
    } catch (e: any) {
      if ([401, 403].includes(e.status)) {
        M(undefined);
        await client.invalidateQueries({ queryKey: ["me"] });
      } else if (!dispatch) M(await cached(id));
      R(e.rejected || "");
      N("");
      E(
        e.status || (navigator.onLine && e.name === "Error")
          ? e.message
          : "Нет подтверждения связи. Сверьте список.",
      );
      return false;
    } finally {
      active.current = false;
    }
  }, [id, dispatch, client]);
  useEffect(() => {
    if (!dispatch) reload();
    const h = setInterval(reload, 5000);
    const names = ["online", "offline", "focus", "pageshow"];
    names.forEach((n) => window.addEventListener(n, reload));
    return () => {
      clearInterval(h);
      names.forEach((n) => window.removeEventListener(n, reload));
    };
  }, [reload, dispatch]);
  const resolveConflict = error &&
    rejected &&
    online &&
    (!m || rejected === m.pending?.[0]?.key) && (
      <button
        className="plain"
        onClick={async () => {
          if (
            await decide({
              title: "Убрать отклонённое действие?",
              message:
                "Проверьте результат с диспетчером. Первая отклонённая отметка будет удалена с устройства.",
              accept: "Убрать",
              danger: true,
            })
          ) {
            await discardConflict(id, rejected);
            await reload();
          }
        }}
      >
        Разобрать расхождение
      </button>
    );
  if (!m)
    return (
      <div className="panel stack">
        <span role={error ? "alert" : "status"}>
          {error ||
            (!online ? "Нет сохранённого рейса" : "Загрузка ведомости…")}
        </span>
        {resolveConflict}
        <button onClick={reload}>Обновить</button>
      </div>
    );
  const view = projection(m),
    st = view.state,
    i = st.index || 0,
    s = m.stops[i],
    pending = m.pending || [],
    url = location.origin + "/app/trip/" + id;
  async function mark(kind: string, p?: Data, extra: Data = {}) {
    if (!m || busy) return;
    const finalStop = i === m.stops.length - 1;
    const phone = kind === "phone";
    const [title, accept] = (
      {
        ready: ["Список пассажиров сверен?", "Подтвердить"],
        arrive: [
          st.phase === "ready" ? "Начать посадку?" : "Отметить прибытие?",
          "Подтвердить",
        ],
        close: ["Закрыть посадку?", "Закрыть посадку"],
        depart: finalStop
          ? ["Завершить рейс?", "Завершить рейс"]
          : ["Подтвердить выезд?", "Выехал"],
        board: ["Пассажир сел в автобус?", "Подтвердить"],
        paid: ["Оплата получена?", "Подтвердить оплату"],
        exit: ["Пассажир вышел?", "Подтвердить"],
        bag: ["Багаж выдан?", "Подтвердить"],
        absent: ["Отметить неявку?", "Отметить неявку"],
        ticket: ["Выдать учебный билет?", "Выдать билет"],
        undo: ["Отменить отметку?", "Отменить отметку"],
        dispute: ["Передать диспетчеру?", "Передать"],
        phone: navigator.onLine
          ? ["Оформить бронь по звонку?", "Забронировать"]
          : ["Сохранить черновик?", "Сохранить"],
      } as Record<string, string[]>
    )[kind];
    const seat = p?.seat ?? extra.items?.[0]?.seat;
    const from = phone ? extra.a : p?.a,
      to = phone ? extra.b : p?.b;
    const route =
      from != null
        ? m.stops[from].city + " → " + m.stops[to].city
        : s.city + " · " + s.address;
    const details = [
      [route, seat && "Место № " + seat].filter(Boolean).join(" · "),
      p?.code && "Бронь " + p.code,
      kind === "paid" && "К оплате · " + rub(p!.fare),
      phone && extra.name + " · " + extra.phone,
      phone && "Чемоданы · " + extra.items[0].bags + " · " + rub(extra.total),
      kind === "undo" &&
        (
          {
            paid: "Оплата",
            board: "Посадка",
            exit: "Выход",
            bag: "Выдача багажа",
          } as Data
        )[extra.field],
      extra.reason,
      !navigator.onLine &&
        "Действие сохранится на устройстве до синхронизации.",
    ]
      .filter(Boolean)
      .join("\n");
    if (
      !(await decide({
        title,
        accept,
        message: "Рейс № " + id + " · " + time(s, st.delay) + " · " + s.city,
        detail: details,
        danger:
          ["absent", "undo", "close"].includes(kind) ||
          (kind === "depart" && finalStop),
      }))
    )
      return;
    B(true);
    E("");
    N("");
    try {
      const action = { kind, seatId: p?.id, ...extra };
      if (dispatch)
        await api(
          kind === "phone" ? "trips/" + id + "/phone-orders" : "stop-events",
          { ...action, trip: id, index: i, rev: m.rev },
        );
      else
        M(await queue(id, { ...action, index: i, assignment: m.assignment }));
      if (kind === "phone") P(false);
      const delivered = await reload();
      if (!delivered && navigator.onLine) return;
      N(
        !navigator.onLine
          ? "На устройстве · не отправлено"
          : kind === "phone"
            ? "Запрос сохранён. Проверьте строку в ведомости."
            : "Отметка сохранена",
      );
    } catch (e: any) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  const people = view.people.filter(
    (p: Data) => p.status !== "hold" && !p.absent,
  );
  const groups: [string, Data[]][] = [
    ["Выходят", people.filter((p: Data) => p.b === i && p.board)],
    ["Садятся", people.filter((p: Data) => p.a === i && p.status !== "block")],
    [
      "К выдаче",
      people.filter((p: Data) => p.b === i && p.board && p.units && !p.bag),
    ],
    ["Не оплачено", people.filter((p: Data) => p.board && !p.paid)],
    ["Весь рейс", people],
  ];
  function person(p: Data) {
    const awaiting = p.status === "waiting";
    function action(k: string, label: string, done = false) {
      return (
        <button
          key={k}
          className={done ? "soft" : ""}
          disabled={
            busy ||
            done ||
            pending.some((d: Data) => d.seatId === p.id && d.kind === k)
          }
          onClick={() => mark(k, p)}
        >
          {done ? "✓ " : ""}
          {!done && k === "paid" ? "Принять оплату" : label}
        </button>
      );
    }
    return (
      <article className="person" key={p.id}>
        <div className="row">
          <strong className="number">{p.seat}</strong>
          <div className="grow">
            <b>
              {p.status === "block" ? "Блокировка" : p.code}{" "}
              {awaiting
                ? "· Сверить"
                : p.exit
                  ? "· Вышел"
                  : p.board
                    ? "· В салоне"
                    : p.coming
                      ? "· Поедет"
                      : ""}
            </b>
            <small>
              {m!.stops[p.a].city} → {m!.stops[p.b].city}
            </small>
          </div>
          <b>{rub(p.fare)}</b>
        </div>
        <small>
          {p.units
            ? "Чемоданы · " + p.bags + " обычных, " + p.large + " больших"
            : "Без чемодана"}
          {p.hand ? " · ручная кладь" : ""}
          {p.reason} {p.ticket ? " · Билет " + p.ticket : ""}
          {p.returning ? " · Возврат" : ""}
        </small>
        {p.status === "confirmed" && st.phase !== "done" && (
          <>
            <div className="actions">
              {p.b === i &&
                p.board &&
                ["arrived", "closed"].includes(st.phase) && (
                  <>
                    {action("exit", "Вышел", p.exit)}
                    {p.units > 0 && action("bag", "Багаж выдан", p.bag)}
                  </>
                )}
              {p.a === i && !p.returning && (
                <>
                  {!p.board &&
                    st.phase === "closed" &&
                    action("absent", "Неявка")}
                  {["arrived", "closed"].includes(st.phase) &&
                    action("board", "Сел", p.board)}
                </>
              )}
              {p.a <= i && !p.returning && action("paid", "Оплачено", p.paid)}
            </div>
            <details>
              <summary>Действия</summary>
              <div className="stack">
                {!p.ticket &&
                  p.a <= i &&
                  action("ticket", "Выдать учебный билет")}
                {["board", "paid", "exit", "bag"].map(
                  (k, j) =>
                    p[k] &&
                    (k === "paid" ||
                      (k === "board"
                        ? p.a === i && !p.exit && !p.extended
                        : p.b === i)) && (
                      <button
                        key={k}
                        className="white"
                        onClick={() => {
                          const reason = prompt("Причина исправления");
                          if (reason) mark("undo", p, { field: k, reason });
                        }}
                      >
                        Отменить · {["посадка", "оплата", "выход", "багаж"][j]}
                      </button>
                    ),
                )}
                {p.source === "phone" && !p.board && !p.returning && online && (
                  <CommandButton
                    seat={p.seat}
                    ticket={!!p.ticket}
                    path="cancel"
                    body={{
                      trip: id,
                      seatId: p.id,
                      reason: "Отмена по звонку",
                    }}
                  >
                    Отменить по звонку
                  </CommandButton>
                )}
                {online && <Contact seat={p.id} />}
                <button
                  className="plain"
                  onClick={() => {
                    const reason = prompt("Что нужно сверить?");
                    if (reason) mark("dispute", p, { reason });
                  }}
                >
                  Передать диспетчеру
                </button>
                {p.board &&
                  !p.exit &&
                  !p.extended &&
                  online &&
                  !pending.length &&
                  p.b < m!.stops.length - 1 && <Extend m={m} p={p} />}
                {p.returning && dispatch && (
                  <CommandButton
                    seat={p.seat}
                    path="return-ticket"
                    body={{
                      trip: id,
                      seatId: p.id,
                      reason: "Возврат подтверждён",
                    }}
                  >
                    Подтвердить возврат
                  </CommandButton>
                )}
              </div>
            </details>
          </>
        )}
        {dispatch && p.status === "block" && (
          <CommandButton
            seat={p.seat}
            path="unblock"
            body={{ trip: id, rev: m!.rev, seatId: p.id }}
          >
            Снять блокировку
          </CommandButton>
        )}
      </article>
    );
  }
  return (
    <div className="stack driver">
      <div role="status" className={online && !error ? "connection" : "alert"}>
        {online && !error ? <CheckCircle2 size={18} /> : <WifiOff size={18} />}{" "}
        {online && !error
          ? "Версия " + m.rev
          : online
            ? "Нужна сверка"
            : "Без сети"}{" "}
        · {stamp(m.saved)} ·{" "}
        {pending.length ? "Не отправлено " + pending.length : "Очередь пуста"}
      </div>
      <div className="panel stack">
        <div className="row">
          <h2>
            <TripName t={m} />
          </h2>
          <small>№ {id}</small>
        </div>
        <button className="soft" onClick={reload}>
          <RefreshCw size={17} /> Синхронизировать
        </button>
        {pending.map((e: Data) => (
          <small key={e.key}>
            {e.kind === "phone"
              ? "Черновик звонка · место " + e.items[0].seat
              : "Ожидает отправки · " +
                ((
                  {
                    board: "посадка",
                    paid: "оплата",
                    bag: "багаж",
                    arrive: "прибытие",
                    close: "закрытие",
                    depart: "отправление",
                    exit: "выход",
                  } as Data
                )[e.kind] || e.kind)}
          </small>
        ))}
        <Feedback error={error} notice={notice} />
        {resolveConflict}
        <div>
          <small>
            {phase[st.phase]} · {m.bus.name}
          </small>
          <h2>
            {time(s, st.delay)} · {s.city}
          </h2>
          <p>
            {s.address} · {s.landmark}
          </p>
        </div>
        {st.phase !== "done" && (
          <div className="actions">
            {st.phase === "ready" && !st.checked && (
              <button
                disabled={busy || pending.length > 0}
                onClick={() =>
                  mark(
                    "ready",
                    undefined,
                    dispatch ? { reason: "Сверка диспетчера" } : {},
                  )
                }
              >
                Сверить список
              </button>
            )}
            <button
              disabled={busy}
              onClick={() =>
                mark(
                  (
                    {
                      ready: "arrive",
                      road: "arrive",
                      arrived: "close",
                      closed: "depart",
                    } as Data
                  )[st.phase],
                )
              }
            >
              {
                (
                  {
                    ready: "На посадке",
                    road: "Прибыл",
                    arrived: "Закрыть посадку",
                    closed:
                      i === m.stops.length - 1 ? "Завершить рейс" : "Выехал",
                  } as Data
                )[st.phase]
              }
            </button>
          </div>
        )}
        {st.freeze && (
          <p className="alert">Продажи остановлены · нужна сверка</p>
        )}
        {i < m.stops.length - 1 && (
          <button className="dark" onClick={() => P(!phone)}>
            <Phone size={18} /> {phone ? "Скрыть форму" : "Бронь по звонку"}
          </button>
        )}
        {phone && i < m.stops.length - 1 && (
          <PhoneForm
            key={i}
            m={view}
            submit={(x: Data) => mark("phone", undefined, x)}
            dispatch={dispatch}
          />
        )}
      </div>
      {groups.map(([name, ps], idx) => (
        <details key={name} className="panel" open={idx < 2 && ps.length > 0}>
          <summary>
            {name} · {ps.length}
          </summary>
          {ps.map(person)}
        </details>
      ))}
      <details className="panel">
        <summary>Ссылка и QR рейса</summary>
        <div className="stack">
          <QRCodeSVG value={url} size={160} />
          <Link to={"/app/trip/" + id}>{url}</Link>
          <Link
            to={
              "/app?driver=" +
              m.driver +
              "&from=" +
              m.stops[0].city +
              "&to=" +
              m.stops.at(-1).city
            }
          >
            Моя страница рейсов
          </Link>
        </div>
      </details>
    </div>
  );
}
function Contact({ seat }: { seat: number }) {
  const a = useAction();
  return (
    <>
      <button
        className="plain"
        onClick={() =>
          a.run(
            "contact",
            { seatId: seat, reason: "Сверка на стоянке" },
            (x) => alert(x.name + " · +" + x.phone),
            "",
          )
        }
      >
        Сверить контакт
      </button>
      {a.feedback}
    </>
  );
}
function Extend({ m, p }: any) {
  const a = useAction(),
    [seat, S] = useState(p.seat),
    [b, B] = useState(p.b + 1),
    price = m.fares[p.b + "-" + b];
  return (
    <div className="stack">
      <Field
        label="Продлить до"
        value={b}
        options={m.stops
          .map((s: Data, i: number) => [i, s.city])
          .slice(p.b + 1)}
        on={(v: string) => B(+v)}
      />
      <Field label="Место" type="number" value={seat} on={S} />
      <button
        disabled={!price}
        onClick={() =>
          a.run("extend", {
            trip: m.id,
            seatId: p.id,
            seat,
            b,
            price,
            consent: true,
          })
        }
      >
        {price ? "Продлить за " + rub(price) : "Нет тарифа"}
      </button>
      {a.feedback}
    </div>
  );
}
export function CommandButton({ path, body, children, seat, ticket }: any) {
  const a = useAction({
    seat,
    ticket,
    label: typeof children === "string" ? children : undefined,
  });
  return (
    <>
      <button
        disabled={a.busy}
        className="soft"
        onClick={() => {
          a.run(path, body);
        }}
      >
        {children}
      </button>
      {a.feedback}
    </>
  );
}
function PhoneForm({ m, submit, dispatch }: any) {
  const action = useAction(),
    pairs = Object.keys(m.fares).filter(
      (x) => +x.split("-")[0] >= m.state.index,
    );
  const [pair, F] = useState(pairs[0]),
    [seat, S] = useState(0),
    [bags, B] = useState(0),
    [name, N] = useState(""),
    [phone, P] = useState("+70000000000");
  if (!pair) return <p>Посадок впереди нет</p>;
  const [a, b] = pair.split("-").map(Number),
    taken = Object.fromEntries(
      m.people
        .filter((p: Data) => p.a < b && a < p.b)
        .map((p: Data) => [p.seat, p.status === "hold" ? "hold" : "taken"]),
    );
  const data = {
    a,
    b,
    items: [{ seat, bags }],
    name,
    phone,
    price: m.fares[pair],
    total: m.fares[pair] + bags * m.bus.bagPrice,
  };
  return (
    <div className="stack">
      <Field
        label="Участок"
        value={pair}
        options={pairs.map((k) => [
          k,
          k
            .split("-")
            .map((i) => m.stops[+i].address)
            .join(" → "),
        ])}
        on={(v: string) => {
          F(v);
          S(0);
        }}
      />
      <Cabin bus={m.bus} taken={taken} selected={[seat]} on={S} />
      <Field label="Имя" value={name} on={N} />
      <Field label="Телефон" type="tel" value={phone} on={P} />
      <Field
        label="Чемоданы"
        options={[0, 1, 2, 3]}
        value={bags}
        on={(v: string) => B(+v)}
      />
      <button
        disabled={!seat || !name || taken[seat]}
        onClick={() => submit(data)}
      >
        {navigator.onLine
          ? "Забронировать · " + rub(data.price + bags * m.bus.bagPrice)
          : "Сохранить черновик"}
      </button>
      <small>
        Дождитесь подтверждения в списке. Черновик не занимает место.
      </small>
      {dispatch && (
        <button
          disabled={!seat}
          className="soft"
          onClick={() => {
            const reason = prompt("Причина блокировки");
            if (reason)
              action.run("blocks", {
                ...data,
                trip: m.id,
                reason,
                minutes: 30,
              });
          }}
        >
          Закрыть на 30 минут
        </button>
      )}
      {action.feedback}
    </div>
  );
}
