import { useState, useRef, useLayoutEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import {
  Armchair,
  ArrowRight,
  Banknote,
  Check,
  CircleCheck,
  ChevronRight,
  Ellipsis,
  QrCode,
  ScanLine,
  RefreshCw,
  Search,
  Luggage as Suitcase,
  WifiOff,
  X,
  UserRoundCheck,
  LogOut,
  BusFront,
  CircleAlert,
} from "lucide-react";
import { type Data, onlineOnly } from "./net";
import { phase, time, stamp, rub, localDate, TripName } from "./ui";
import { Sheet } from "./Sheet";
import { PassengerScanner } from "./PassengerScanner";
import { findPeople, manifestRows, type View } from "./manifest";

const events: Record<string, string> = {
  board: "Посадка",
  paid: "Оплата",
  bag: "Выдача багажа",
  arrive: "Прибытие",
  close: "Закрытие посадки",
  depart: "Выезд",
  exit: "Выход",
  absent: "Неявка",
  dispute: "Сверка",
  ticket: "Билет",
  undo: "Исправление",
  ready: "Список сверен",
  phone: "Черновик звонка",
};
type Props = {
  m: Data;
  busy: boolean;
  dispatch: boolean;
  online: boolean;
  error: string;
  notice: string;
  reload: () => void;
  mark: (kind: string, p?: Data, extra?: Data) => void;
  more: (p: Data) => ReactNode;
  phone: ReactNode;
  conflict: ReactNode;
};
export function Roster({
  m,
  busy,
  dispatch,
  online,
  error,
  notice,
  reload,
  mark,
  more,
  phone,
  conflict,
}: Props) {
  const { id, state: st, stops, pending = [] } = m;
  const i = st.index ?? 0,
    s = stops[i],
    last = i === stops.length - 1;
  const stopOpen = ["arrived", "closed"].includes(st.phase);
  const done = st.phase === "done";
  const rows = manifestRows(m);
  const [tab, select] = useState<View>();
  const [query, search] = useState("");
  const [selected, open] = useState<number | "qr" | "sync" | "scan" | null>(
    null,
  );
  const row = rows.all.find((p) => p.id === selected);
  const bar = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [remainingOnly, limit] = useState(false);
  const active = tab ?? (done || !rows.stop.length ? "all" : "stop");
  const remaining = remainingOnly && rows.remaining.length > 0;
  const visible = query.trim()
    ? findPeople(rows.all, query)
    : remaining
      ? rows.remaining
      : rows[active];
  const url = location.origin + "/app/trip/" + id;
  const direct = dispatch || onlineOnly();
  const locked = busy || (!online && direct);
  const connection = !online
    ? "Без сети"
    : error
      ? "Нужна сверка"
      : onlineOnly() && !dispatch
        ? "Только онлайн"
        : "На связи";
  const journal = pending.length
    ? "Не отправлено " + pending.length
    : "Очередь пуста";
  const waiting = rows.remaining.length;
  const exitCount = rows.exit.filter(
    (p) => !p.exit || (p.units && !p.bag),
  ).length;
  const entered = rows.enter.filter((p) => p.board).length;
  const frozen = st.phase === "closed" && waiting > 0;
  const step: Record<string, [string, string]> = {
    ready: ["arrive", "На посадке"],
    arrived: ["close", "Закрыть посадку"],
    closed: ["depart", last ? "Завершить рейс" : "Выехал"],
    road: ["arrive", "Прибыл"],
  };
  const [kind, caption] = step[st.phase] || [];
  function reset(next?: View, remaining = false) {
    search("");
    select(next);
    limit(remaining);
    if (bar.current && bar.current.getBoundingClientRect().top <= 1)
      bar.current.parentElement
        ?.querySelector(".roster-anchor")
        ?.scrollIntoView({ block: "start" });
  }
  useLayoutEffect(() => {
    if (!waiting) limit(false);
  }, [waiting]);
  useLayoutEffect(() => {
    if (done) {
      search("");
      select("all");
      limit(false);
    }
  }, [done]);
  function item(p: Data) {
    const block = p.status === "block",
      confirmed = p.status === "confirmed";
    const out = p.b === i && p.board;
    const entering = p.a === i && !p.returning;
    const occupied = entering && !p.board && rows.occupied.has(p.seat);
    const can = confirmed && !done && !p.returning;
    const unpaid = p.board && !p.paid && !p.returning;
    const route = stops[p.a].city + " → " + stops[p.b].city;
    const state = block
      ? "Блокировка"
      : p.returning
        ? "Возврат"
        : !confirmed
          ? "Сверить бронь"
          : p.exit
            ? "Вышел"
            : p.board
              ? "В салоне"
              : p.coming
                ? "Поедет"
                : p.a > i
                  ? "Позже"
                  : p.a === i
                    ? "К посадке"
                    : "Не сел";
    const finished =
      p.board && p.paid && (!out || (p.exit && (!p.units || p.bag)));
    const bags = [
      p.bags > 0 && p.bags + " до 10 кг",
      p.large > 0 && p.large + " до 20 кг",
      p.hand && "Ручная кладь",
    ]
      .filter(Boolean)
      .join(" · ");
    function action(k: string, label: string, complete = false) {
      const Icon =
        k === "board"
          ? UserRoundCheck
          : k === "paid"
            ? Banknote
            : k === "bag"
              ? Suitcase
              : k === "absent"
                ? CircleAlert
                : LogOut;
      return (
        <button
          key={k}
          className={
            complete
              ? "marked"
              : k === "absent"
                ? "no-show"
                : k === "paid" && !p.board && stopOpen && entering
                  ? "take-money"
                  : ""
          }
          disabled={
            locked ||
            complete ||
            pending.some((d: Data) => d.seatId === p.id && d.kind === k)
          }
          onClick={() => mark(k, p)}
        >
          {complete ? (
            <span>✓ {label}</span>
          ) : (
            <>
              <Icon size={17} />
              {label}
            </>
          )}
        </button>
      );
    }
    return (
      <article
        className={"person" + (finished ? " checked" : "")}
        key={p.id}
        aria-label={"Место " + p.seat + " · " + route}
      >
        <div className="r-main">
          <strong className="r-seat">{p.seat}</strong>
          <div className="r-name">
            <div>
              <b>{block ? "Блокировка" : p.code}</b>
              {!block && (
                <span
                  className={p.board ? "success" : p.coming ? "coming" : ""}
                >
                  {state}
                </span>
              )}
            </div>
            <small>{route}</small>
          </div>
          {((confirmed && !done) || (dispatch && block)) && (
            <button
              className="r-more"
              aria-label={"Действия · место " + p.seat + " · " + p.code}
              onClick={() => open(p.id)}
            >
              <Ellipsis size={22} />
            </button>
          )}
        </div>
        {!block && (
          <div className="r-meta">
            <span>
              {bags ? (
                <>
                  <Suitcase size={15} />
                  {bags}
                </>
              ) : (
                "Без чемодана"
              )}
            </span>
            <b className={unpaid ? "owed" : p.paid ? "success" : ""}>
              {p.paid && <CircleCheck size={15} />}
              {p.online && "Оплачено онлайн · "}
              {rub(p.fare)}
            </b>
          </div>
        )}
        {p.reason && <small>{p.reason}</small>}
        {p.ticket && (
          <small>Билет {p.ticket === true ? "в очереди" : p.ticket}</small>
        )}
        {p.dispute && <small>Передано диспетчеру</small>}
        {p.returning && <small>Ожидает подтверждения возврата</small>}
        {occupied && (
          <button
            className="r-hint"
            onClick={() => {
              reset("stop");
              search(String(p.seat));
            }}
          >
            Сначала отметьте выход с места № {p.seat}
            <ChevronRight size={16} />
          </button>
        )}
        {can && (
          <div className="r-actions">
            {out && stopOpen && action("exit", "Вышел", p.exit)}
            {out &&
              stopOpen &&
              p.units > 0 &&
              action("bag", "Багаж выдан", p.bag)}
            {entering &&
              !occupied &&
              stopOpen &&
              action("board", "Сел", p.board)}
            {p.a <= i &&
              !p.online &&
              (!out || !p.paid) &&
              action("paid", p.paid ? "Оплачено" : "Принять оплату", p.paid)}
            {entering &&
              !p.board &&
              st.phase === "closed" &&
              action("absent", "Неявка")}
          </div>
        )}
      </article>
    );
  }
  const filters: [View, string, string | number][] = [
    ["stop", "Остановка", rows.stop.length],
    ["aboard", "В салоне", rows.aboard.length],
    ["due", "К оплате", rub(rows.amount)],
    ["all", "Весь рейс", rows.all.length],
  ];
  const close = () => open(null);

  return (
    <div className={"driver roster" + (dispatch ? " dispatch-roster" : "")}>
      <section className="r-hero">
        <div className="r-title">
          <h2>
            <TripName t={m} />
          </h2>
          <small>№ {id}</small>
        </div>
        <div className="r-where">
          <div>
            <span>
              {st.phase === "road" ? "Следующая" : phase[st.phase]} ·{" "}
              {localDate(s, st.delay)}
            </span>
            <strong>{s.city}</strong>
            <small>
              {s.address}
              {s.landmark ? " · " + s.landmark : ""}
            </small>
          </div>
          <div>
            <b>{time(s, st.delay)}</b>
            <small>
              {st.delay > 0
                ? "+" + st.delay + " мин"
                : i + 1 + " из " + stops.length}
            </small>
          </div>
        </div>
        <div className="r-tools">
          {!last && !done && phone}
          <button onClick={() => open("qr")}>
            <QrCode size={19} />
            QR рейса
          </button>
        </div>
      </section>
      {!!st.freeze && (
        <p className="alert">Продажи остановлены · нужна сверка</p>
      )}
      <div className="roster-anchor" />
      <div className="r-bar" ref={bar}>
        <div className="r-tabs" role="group" aria-label="Списки пассажиров">
          {filters.map(([key, title, value]) => (
            <button
              key={key}
              className={key === "due" && rows.amount ? "outstanding" : ""}
              aria-pressed={!query.trim() && !remaining && active === key}
              onClick={() => reset(key)}
            >
              <b
                className={
                  key === "due" && rows.amount >= 10000000
                    ? "long-amount"
                    : undefined
                }
              >
                {value}
              </b>
              {title}
            </button>
          ))}
        </div>
        <div className="r-find">
          <label>
            <Search size={18} />
            <input
              ref={field}
              type="text"
              enterKeyHint="search"
              autoComplete="off"
              spellCheck={false}
              placeholder="Место или код"
              aria-label="Номер места, код брони или билета"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                limit(false);
                if (bar.current && bar.current.getBoundingClientRect().top <= 1)
                  bar.current.previousElementSibling?.scrollIntoView();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") field.current?.blur();
                if (e.key === "Escape") search("");
              }}
            />
            {query && (
              <button
                aria-label="Очистить поиск"
                onClick={() => {
                  reset(tab);
                  field.current?.focus();
                }}
              >
                <X size={17} />
              </button>
            )}
          </label>
          <button
            className="scan-open"
            aria-label="Сканировать билет"
            title="Сканировать билет"
            onClick={() => open("scan")}
          >
            <ScanLine size={22} />
          </button>
          <button
            className={
              "r-network" + (error || !online || pending.length ? " warn" : "")
            }
            onClick={() => open("sync")}
            aria-label={"Связь · " + connection + " · " + journal}
          >
            {!online ? (
              <WifiOff size={16} />
            ) : error ? (
              <CircleAlert size={16} />
            ) : pending.length ? (
              <RefreshCw size={16} />
            ) : (
              <Check size={16} />
            )}
            <span>{pending.length ? journal : connection}</span>
          </button>
        </div>
        {(error || (!online && direct)) && (
          <div role="alert" className="r-problem">
            <span>{error || "Для отметок нужно подключение к сети"}</span>
            <button onClick={() => open("sync")}>Подробнее</button>
          </div>
        )}
      </div>
      <div className="r-state">
        <span>
          {query.trim()
            ? "По всему рейсу · " + visible.length
            : remaining
              ? "Осталось проверить · " + waiting
              : active === "stop"
                ? s.city +
                  " · " +
                  (rows.exit.length
                    ? "выходят " + rows.exit.length + " · "
                    : "") +
                  "садятся " +
                  rows.enter.length
                : active === "due"
                  ? "Не оплатили · " + rows.due.length
                  : active === "aboard"
                    ? "Сейчас в автобусе"
                    : "Все места · " + rows.all.length}
        </span>
        {query.trim() || remaining ? (
          <button className="plain" onClick={() => reset()}>
            Сбросить
          </button>
        ) : (
          <button
            className="r-refresh"
            aria-label="Синхронизировать"
            disabled={(direct && !online) || busy}
            onClick={reload}
          >
            <RefreshCw size={16} />
          </button>
        )}
      </div>
      <section className="r-people" aria-label="Пассажиры">
        {visible.map(item)}
        {!visible.length && (
          <div className="r-empty">
            <Armchair size={28} />
            <b>
              {query.trim()
                ? "Ничего не найдено"
                : active === "due"
                  ? "Долгов по оплате нет"
                  : active === "aboard"
                    ? "В салоне пока никого"
                    : active === "stop"
                      ? "Здесь нет посадки и выхода"
                      : "Нет пассажиров"}
            </b>
            {query.trim() ? (
              <small>Введите номер места или код с билета.</small>
            ) : (
              active !== "all" && (
                <button className="plain" onClick={() => reset("all")}>
                  Показать весь рейс
                </button>
              )
            )}
          </div>
        )}
      </section>
      <div className="r-footnote">
        <BusFront size={17} />
        {m.bus.name} · {stamp(m.saved)}
      </div>
      <div className="r-dock">
        {st.phase === "ready" && !st.checked ? (
          <button
            className="soft"
            disabled={locked || pending.length > 0}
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
        ) : (
          <div>
            <small>
              {done
                ? "Завершён · рейс № " + id
                : st.phase === "road"
                  ? "Следующая остановка"
                  : frozen
                    ? "Проверить места"
                    : exitCount
                      ? "Выход и багаж"
                      : "Сели на остановке"}
            </small>
            <b>
              {done
                ? localDate(s, st.delay)
                : st.phase === "road"
                  ? s.city
                  : frozen
                    ? "№ " +
                      rows.remaining
                        .slice(0, 3)
                        .map((p) => p.seat)
                        .join(", ") +
                      (waiting > 3 ? "…" : "")
                    : exitCount
                      ? "Осталось " + exitCount
                      : entered + " из " + rows.enter.length}
            </b>
          </div>
        )}
        {done ? (
          <CircleCheck size={26} className="success" />
        ) : frozen ? (
          <button
            onClick={() => {
              reset("stop", true);
              bar.current?.previousElementSibling?.scrollIntoView();
            }}
          >
            Проверить · {waiting}
            <ChevronRight size={17} />
          </button>
        ) : (
          kind && (
            <button disabled={locked} onClick={() => mark(kind)}>
              {caption}
              <ArrowRight size={17} />
            </button>
          )
        )}
      </div>
      {notice && (
        <div className="r-toast" aria-live="polite">
          {notice}
        </div>
      )}
      {row && (
        <Sheet title={"Место № " + row.seat} close={close}>
          <div className="r-overview">
            <b>
              {row.code} · {rub(row.fare)}
            </b>
            <small>
              {stops[row.a].city} → {stops[row.b].city}
            </small>
          </div>
          {more(row)}
        </Sheet>
      )}
      {selected === "scan" && (
        <PassengerScanner
          close={close}
          manual={() => {
            close();
            requestAnimationFrame(() => field.current?.focus());
          }}
          find={(code) => {
            if (
              !rows.all.some((p) => p.status === "confirmed" && p.code === code)
            )
              return false;
            close();
            reset("all");
            search(code);
            bar.current?.previousElementSibling?.scrollIntoView();
            return true;
          }}
        />
      )}
      {selected === "qr" && (
        <Sheet title="Ссылка на рейс" close={close}>
          <div className="r-qr">
            <QRCodeSVG value={url} size={192} />
            <b>
              <TripName t={m} />
            </b>
            <small>
              {localDate(stops[0], st.delay)} · {time(stops[0], st.delay)} · №{" "}
              {id}
            </small>
          </div>
          <Link className="btn" to={"/app/trip/" + id}>
            Открыть рейс
          </Link>
          <Link
            to={
              "/app?driver=" +
              m.driver +
              "&from=" +
              stops[0].city +
              "&to=" +
              stops.at(-1).city
            }
          >
            Моя страница рейсов
          </Link>
        </Sheet>
      )}
      {selected === "sync" && (
        <Sheet title={connection} close={close}>
          <b>{journal}</b>
          {direct && !dispatch && (
            <p>
              На этом подключении отметки отправляются сразу на сервер. Без сети
              вносить изменения нельзя.
            </p>
          )}
          {pending.map((e: Data) => (
            <small key={e.key}>
              {events[e.kind]}{" "}
              {e.seatId || e.items
                ? "· место № " +
                  (e.items?.[0]?.seat ??
                    m.people.find((p: Data) => p.id === e.seatId)?.seat ??
                    "—")
                : ""}
            </small>
          ))}
          {error && <p className="alert">{error}</p>}
          {conflict}
          <small>
            Версия {m.rev} · {stamp(m.saved)}
          </small>
          <button
            disabled={!online || busy}
            onClick={() => {
              reload();
              close();
            }}
          >
            Синхронизировать
          </button>
        </Sheet>
      )}
    </div>
  );
}
