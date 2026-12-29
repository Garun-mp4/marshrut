import { useDecision } from "./Decision";
import { useState, useEffect, useCallback, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Phone } from "lucide-react";
import { Roster } from "./Roster";
import { DriverTrips } from "./DriverTrips";
import { Sheet } from "./Sheet";
import "./driver.css";
import {
  type Data,
  api,
  cached,
  device,
  onlineOnly,
  queue,
  sync,
  db,
  projection,
  discardConflict,
} from "./net";
import {
  Field,
  Cabin,
  useData,
  Wait,
  time,
  localDate,
  rub,
  Feedback,
  useAction,
} from "./ui";

export function Driver({
  carrier,
  details,
  overview,
  editor,
}: {
  overview?: boolean;
  editor?: boolean;
  carrier?: number;
  details?: boolean;
}) {
  const { id } = useParams(),
    [history, showHistory] = useState(false),
    q = useData(
      id
        ? ""
        : "driver" +
            (carrier
              ? "?carrier=" + carrier + (history ? "&history=1" : "")
              : ""),
      10000,
    );
  if (id)
    return (
      <div className="manifest-page">
        <div className="r-nav">
          <Link to="/app/driver/cab/trips">
            <ChevronLeft size={18} />
            Рейсы
          </Link>
          <h1>Ведомость</h1>
        </div>
        <Manifest key={id} id={+id} />
      </div>
    );
  return (
    <>
      {!overview && (
        <>
          <h1>Мои рейсы</h1>
          <div className="row tabs">
            {[false, true].map((done) => (
              <button
                key={String(done)}
                aria-pressed={history === done}
                className={history === done ? "dark" : "white"}
                onClick={() => showHistory(done)}
              >
                {done ? "Завершённые" : "Текущие и будущие"}
              </button>
            ))}
          </div>
        </>
      )}
      {!q.data ? (
        <Wait q={q} />
      ) : (
        <DriverTrips
          key={String(history)}
          items={q.data.filter((t: Data) => !carrier || t.company === carrier)}
          details={details}
          overview={overview}
          editor={editor}
          history={history}
        />
      )}
    </>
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
    active = useRef<Promise<boolean> | null>(null),
    [online, O] = useState(navigator.onLine);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => N(""), 2400);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const direct = !dispatch && onlineOnly();
  const m = dispatch ? shared.data : copy;
  const refresh = useCallback(async () => {
    try {
      if (!dispatch && !direct) {
        const saved = await cached(id);
        // Completed manifests are deliberately removed from IndexedDB.
        // Keep the live view mounted until its replacement arrives.
        if (saved || !navigator.onLine) M(saved);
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
      } else if (!dispatch && !direct) M(await cached(id));
      R(e.rejected || "");
      N("");
      E(
        e.status || (navigator.onLine && e.name === "Error")
          ? e.message
          : "Нет подтверждения связи. Сверьте список.",
      );
      return false;
    }
  }, [id, dispatch, client, direct]);
  const reload = useCallback(() => {
    O(navigator.onLine);
    active.current ??= refresh().finally(() => {
      active.current = null;
    });
    return active.current;
  }, [refresh]);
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
    pending = m.pending || [];
  async function mark(kind: string, p?: Data, extra: Data = {}) {
    if (!m || busy || (!navigator.onLine && (direct || dispatch))) return;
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
      kind !== "paid" && p?.code && "Бронь " + p.code,
      kind === "undo" &&
        extra.field === "paid" &&
        rub(p!.fare) + " · исправление без возврата денег",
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
    const answer = await decide({
      choices: kind === "paid" ? m.methods : undefined,
      input:
        kind === "undo"
          ? "Причина исправления"
          : kind === "dispute"
            ? "Что нужно сверить?"
            : undefined,
      title,
      accept,
      message:
        "Рейс № " +
        id +
        " · " +
        localDate(s, st.delay) +
        " · " +
        time(s, st.delay) +
        " · " +
        s.city,
      detail: details,
      danger:
        ["absent", "undo", "close"].includes(kind) ||
        (kind === "depart" && finalStop),
    });
    if (!answer) return;
    if (kind === "paid" && m.methods)
      extra = { ...extra, method: answer, amount: p!.fare };
    if (kind === "undo" || kind === "dispute")
      extra = { ...extra, reason: answer };
    if ((dispatch || direct) && !navigator.onLine) {
      E("Нет связи. Повторите действие после подключения.");
      return;
    }
    B(true);
    E("");
    N("");
    try {
      const action = { kind, seatId: p?.id, ...extra };
      if (dispatch || direct)
        await api(
          kind === "phone"
            ? "trips/" + id + "/phone-orders"
            : direct
              ? "sync"
              : "stop-events",
          {
            ...action,
            trip: id,
            index: i,
            rev: m.rev,
            ...(direct
              ? {
                  device,
                  assignment: m.assignment,
                  seq: (st.seq ?? 0) + 1,
                  at: Date.now(),
                }
              : {}),
          },
        );
      else
        M(await queue(id, { ...action, index: i, assignment: m.assignment }));
      if (kind === "phone") P(false);
      // A poll started before the write can still return the old seat state.
      if (active.current) await active.current;
      const delivered = await reload();
      if (!delivered && navigator.onLine) return;
      N(
        !navigator.onLine && !direct && !dispatch
          ? "На устройстве · не отправлено"
          : kind === "phone"
            ? "Запрос сохранён. Проверьте строку в ведомости."
            : "Отметка сохранена",
      );
    } catch (e: any) {
      E(
        e.status || !direct
          ? e.message
          : "Нет ответа. Синхронизируйте ведомость и проверьте отметку.",
      );
    } finally {
      B(false);
    }
  }

  return (
    <Roster
      key={i}
      m={view}
      busy={busy}
      dispatch={dispatch}
      online={online}
      error={error}
      notice={notice}
      reload={reload}
      mark={mark}
      conflict={resolveConflict}
      phone={
        <>
          <button
            disabled={busy || (!online && (dispatch || direct))}
            onClick={() => {
              N("");
              P(true);
            }}
          >
            <Phone size={17} />
            Бронь по звонку
          </button>
          {phone && (
            <Sheet title="Бронь по звонку" close={() => P(false)}>
              <PhoneForm
                key={i}
                m={view}
                submit={(x: Data) => mark("phone", undefined, x)}
                dispatch={dispatch}
              />
              {error && (
                <p role="alert" className="alert">
                  {error}
                </p>
              )}
            </Sheet>
          )}
        </>
      }
      more={(p) =>
        p.status === "block" ? (
          <CommandButton
            seat={p.seat}
            path="unblock"
            body={{ trip: id, rev: m.rev, seatId: p.id }}
          >
            Снять блокировку
          </CommandButton>
        ) : (
          <fieldset
            className="r-secondary stack"
            disabled={busy || (!online && (dispatch || onlineOnly()))}
          >
            {!p.ticket && !p.returning && p.a <= i && (
              <button onClick={() => mark("ticket", p)}>
                Выдать учебный билет
              </button>
            )}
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
                    onClick={() => mark("undo", p, { field: k })}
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
              disabled={!!p.dispute}
              onClick={() => mark("dispute", p)}
            >
              Передать диспетчеру
            </button>
            {p.board &&
              !p.exit &&
              !p.extended &&
              online &&
              !pending.length &&
              p.b < m!.stops.length - 1 && (
                <details>
                  <summary>Продлить поездку</summary>
                  <Extend m={m} p={p} />
                </details>
              )}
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

            <Feedback error={error} notice={notice} />
          </fieldset>
        )
      }
    />
  );
}
function Contact({ seat }: { seat: number }) {
  const a = useAction();
  const [contact, show] = useState<Data>();
  return (
    <>
      <button
        className="plain"
        onClick={() =>
          a.run(
            "contact",
            { seatId: seat, reason: "Сверка на стоянке" },
            show,
            "",
          )
        }
      >
        Сверить контакт
      </button>
      {contact && (
        <p className="r-overview">
          {contact.name} ·{" "}
          {contact.phone ? (
            <a href={"tel:+" + contact.phone}>+{contact.phone}</a>
          ) : (
            "Телефон не указан"
          )}
        </p>
      )}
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
          onClick={() =>
            action.run("blocks", { ...data, trip: m.id, minutes: 30 })
          }
        >
          Закрыть на 30 минут
        </button>
      )}
      {action.feedback}
    </div>
  );
}
