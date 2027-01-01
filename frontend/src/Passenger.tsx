import { Checkout } from "./Checkout";
import { Refunds } from "./Refunds";
import { Empty } from "./Entry";
import { Button, Feedback } from "./design";
import { BookingReview, luggage } from "./BookingReview";
import {
  useContext,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowRightLeft,
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  BadgeCheck,
  Star,
  Armchair,
  Bell,
  MapPin,
  BriefcaseBusiness,
} from "lucide-react";
import { Baggage, Sheet, TripDetails, CheckoutTrip } from "./TripDetails";
import { PassengerForm } from "./PassengerForm";
import { Ticket } from "./Ticket";
import { ticketData } from "./ticketData";
import { OrderList } from "./OrderList";
import { needsReply } from "./currentOrder";
import { TripPlans } from "./TripPlans";
import { leavesAfter, returnTime } from "./itinerary";
import { Times } from "./Times";
import { NoTrips, SearchTools, type TripFilters } from "./SearchTools";
import { initialisePeople } from "./traveller";
import { TicketDetails } from "./TicketDetails";
import { type Data, db } from "./net";
import {
  useAction,
  useData,
  Wait,
  Login,
  Title,
  Session,
  Field,
  Cabin,
  time,
  localDate,
  rub,
  today,
  date,
  stamp,
  phase,
} from "./ui";
import { criteria, plural } from "./profileTools";
export function adjacent(t: Data, n: number) {
  for (const r of t.bus.rows) {
    let run: number[] = [];
    for (const x of r) {
      if (x > 0 && !t.taken[x]) run.push(x);
      else run = [];
      if (run.length === n) return run;
    }
  }
  return [];
}
// Keep only the last opened result, scoped to its search history entry.
let returnToResult: { key: string; id: string; top: number } | undefined;
export function Search() {
  const { key, state } = useLocation();
  const [refreshing, refresh] = useState("");
  const [p, set] = useSearchParams(),
    from = p.get("from") || "Астрахань",
    to = p.get("to") || "Кизляр",
    day = p.get("date") || today(),
    count = +(p.get("count") || 1);
  const cutoff = Number(p.get("after"));
  const after =
    Number.isSafeInteger(cutoff) &&
    Number.isFinite(new Date(cutoff).getTime()) &&
    cutoff > 0
      ? cutoff
      : 0;
  const arrival = returnTime(after, p.get("zone"));
  // History state survives reload and Back/Forward, but never follows a new search.
  const [filter, setFilter] = useState<TripFilters>(
    () => history.state?.tripFilters || state?.filters || {},
  );
  function apply(filters: TripFilters) {
    // A filter is a local change. Replacing the route would change the
    // history key under the focused result and defer the list update.
    setFilter(filters);
    history.replaceState({ ...history.state, tripFilters: filters }, "");
  }
  useLayoutEffect(() => {
    setFilter(history.state?.tripFilters || state?.filters || {});
  }, [key, state]);
  const saveFilters = (filters: TripFilters) => ({
    replace: true,
    state: { ...state, filters },
  });
  const q = useData(
    "trips?" +
      new URLSearchParams({
        from,
        to,
        includeFull: "1",
        date: day,
        ...(after ? { after: String(after) } : {}),
        count: String(count),
        driver: p.get("driver") || "",
      }),
    5000,
  );
  useEffect(() => {
    const saved = returnToResult;
    if (!q.data || q.isFetching || saved?.key !== key) return;
    // Wait for the app's route scroll reset, then align the same stop pair.
    const frame = requestAnimationFrame(() => {
      returnToResult = undefined;
      const card = document.getElementById(saved.id);
      if (!card) {
        const next = document.querySelector<HTMLElement>(
          ".trip-link, .empty-search",
        );
        next?.focus({ preventScroll: true });
        next?.scrollIntoView({ block: "center" });
        return;
      }
      card.focus({ preventScroll: true });
      window.scrollBy(0, card.getBoundingClientRect().top - saved.top);
    });
    return () => cancelAnimationFrame(frame);
  }, [key, q.data, q.isFetching]);
  const change = (x: Data) => {
    const next = { ...filter };
    if (x.from && x.from !== from) delete next.stop;
    if (x.count === "1") delete next.next;
    set(
      {
        from,
        to,
        date: day,
        count: String(count),
        ...(p.has("driver") ? { driver: p.get("driver")! } : {}),
        ...(p.has("linked") ? { linked: p.get("linked")! } : {}),
        ...(after && !x.from && !x.to
          ? { after: String(after), zone: p.get("zone") || "" }
          : {}),
        ...x,
      },
      saveFilters(next),
    );
  };
  const cities = useData("cities").data || ["Астрахань", "Кизляр", "Махачкала"];
  const available: Data[] = q.data?.items || [];
  const trips = after
    ? available.filter((t) => leavesAfter(t, after))
    : available;
  const matching = (f: TripFilters) =>
    trips.filter(
      (t) =>
        (!f.next || count === 1 || adjacent(t, count).length > 0) &&
        (!f.max || t.price <= Number(f.max) * 100) &&
        (!f.time || time(t.stops[t.a], t.delay) >= f.time) &&
        (!f.stop || t.stops[t.a].address === f.stop),
    );
  const items = matching(filter);
  const full: Data[] = [
    ...(q.data?.unavailable || []),
    ...(filter.next && count > 1
      ? trips.filter((t) => !adjacent(t, count).length)
      : []),
  ].filter(
    (t) =>
      (!filter.max || t.price <= Number(filter.max) * 100) &&
      (!filter.time || time(t.stops[t.a], t.delay) >= filter.time) &&
      (!filter.stop || t.stops[t.a].address === filter.stop),
  );
  const other = full.length ? (
    <section className="service stack">
      <h2>Другие выезды · {date(day)}</h2>
      {full.map((t) => (
        <div className="panel row" key={[t.id, t.a, t.b].join("-")}>
          <div>
            <b>
              {time(t.stops[t.a], t.delay)} · {t.carrier}
            </b>
            <small>
              {t.stops[t.a].address} → {t.stops[t.b].address}
            </small>
            <small>
              {t.error ||
                (filter.next
                  ? "Нет мест рядом"
                  : t.free
                    ? "Недостаточно мест"
                    : "Свободных мест нет")}
            </small>
          </div>
          {!t.error && (
            <Link
              className="soft btn"
              to={
                "/app/waitlist?trip=" +
                t.id +
                "&pair=" +
                t.a +
                "-" +
                t.b +
                "&count=" +
                count +
                "&together=" +
                Number(!!filter.next)
              }
            >
              Лист ожидания
            </Link>
          )}
        </div>
      ))}
    </section>
  ) : null;
  const selectDay = (d: string) => change({ date: d });
  return (
    <>
      <Title small="Междугородние поездки">
        {after ? "Обратный рейс" : "Куда поедем?"}
      </Title>
      {after > 0 && (
        <div className="return-search">
          <span>
            {arrival ? (
              <>
                Прибытие в город отправления · <strong>{arrival}</strong>
                <br />
                Показаны только более поздние рейсы.
              </>
            ) : (
              "Только рейсы после прибытия в пункт назначения."
            )}
          </span>
          <button
            className="plain"
            onClick={() => {
              const params = new URLSearchParams(p);
              params.delete("after");
              params.delete("zone");
              set(params, saveFilters(filter));
            }}
          >
            Показать все
          </button>
        </div>
      )}
      {p.has("driver") && (
        <div className="note row">
          Рейсы одного водителя <Link to="/app">Все водители</Link>
        </div>
      )}
      <div className="panel search">
        <Field
          label="Откуда"
          options={cities}
          value={from}
          on={(v: string) => change({ from: v, to: v === to ? from : to })}
        />
        <button
          className="round"
          aria-label="Обменять города"
          onClick={() => change({ from: to, to: from })}
        >
          <ArrowRightLeft size={18} />
        </button>
        <Field
          label="Куда"
          options={cities}
          value={to}
          on={(v: string) => change({ to: v, from: v === from ? to : from })}
        />
        <Field
          label="Дата отправления"
          type="date"
          min={today(-1)}
          value={day}
          on={(v: string) => change({ date: v })}
        />
        <Field
          label="Пассажиры"
          options={[1, 2, 3, 4, 5, 6, 7, 8]}
          value={count}
          on={(v: string) => change({ count: v })}
        />
        <Button
          pending={refreshing === key && !q.isPaused}
          onClick={async () => {
            refresh(key);
            try {
              await q.refetch({ cancelRefetch: false });
            } finally {
              refresh((prev) => (prev === key ? "" : prev));
            }
          }}
        >
          {refreshing === key && !q.isPaused ? "Ищем рейсы…" : "Найти рейсы"}
        </Button>
      </div>
      {q.data && (q.isRefetchError || q.isPaused) && (
        <Feedback error="Не удалось обновить рейсы. Показаны прежние данные. Проверьте связь и нажмите «Найти рейсы»." />
      )}
      <SearchTools
        day={day}
        selectDay={selectDay}
        filters={filter}
        apply={apply}
        count={count}
        trips={trips}
        preview={(f) => matching(f).length}
      />
      {!items.length && other}
      {!q.data ? (
        <Wait q={q} />
      ) : !items.length ? (
        <NoTrips
          day={day}
          full={!!full.length}
          nearest={q.data.nearest || []}
          filtered={
            trips.length > 0 || (!full.length && !!q.data.unavailable?.length)
          }
          afterArrival={!!after && !trips.length}
          reset={() => apply({})}
          selectDay={selectDay}
        />
      ) : (
        items.map((t, i) => (
          <div key={[t.id, t.a, t.b].join("-")}>
            {(!i || period(items[i - 1]) !== period(t)) && (
              <small className="group">
                {period(t)} · {date(day)} · местное время
              </small>
            )}
            <TripResult
              t={t}
              count={count}
              linked={p.get("linked")}
              remember={(card) => {
                returnToResult = {
                  key,
                  id: card.id,
                  top: card.getBoundingClientRect().top,
                };
              }}
            />
          </div>
        ))
      )}
      {items.length ? other : null}
    </>
  );
}
function period(t: Data) {
  const hour = Number(time(t.stops[t.a], t.delay).slice(0, 2));
  return hour < 6 ? "Ночь" : hour < 12 ? "Утро" : hour < 18 ? "День" : "Вечер";
}
function TripResult({
  t,
  count,
  linked,
  remember,
}: {
  t: Data;
  count: number;
  linked: string | null;
  remember: (card: HTMLAnchorElement) => void;
}) {
  const params = new URLSearchParams({
    pair: t.a + "-" + t.b,
    count: String(count),
  });
  if (linked) params.set("linked", linked);
  const start = t.stops[t.a];
  const reviews: Data[] = t.reviews;
  const rating =
    reviews.length &&
    (
      reviews.reduce((sum, r) => sum + r.score, 0) / reviews.length
    ).toLocaleString("ru", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  return (
    <article className="result">
      <Link
        className="panel trip-link"
        id={["trip", t.id, t.a, t.b].join("-")}
        onClick={(event) => {
          if (
            !event.metaKey &&
            !event.ctrlKey &&
            !event.shiftKey &&
            !event.altKey
          )
            remember(event.currentTarget);
        }}
        to={"/app/trip/" + t.id + "?" + params}
      >
        <div className="itinerary">
          <Times t={t} />
          {start.landmark && (
            <p className="pickup">
              <MapPin size={16} aria-hidden />
              {start.landmark}
            </p>
          )}
        </div>
        <div className="trip-operator">
          <div className="operator-line">
            <h3>
              {t.carrier}{" "}
              <BadgeCheck
                size={17}
                color="var(--blue)"
                aria-label="Перевозчик проверен"
              />
            </h3>
            <span className="trip-rating">
              <Star
                size={15}
                aria-hidden
                fill={reviews.length ? "currentColor" : "none"}
              />
              {reviews.length
                ? rating +
                  " · " +
                  reviews.length +
                  " " +
                  plural(reviews.length, ["отзыв", "отзыва", "отзывов"])
                : "Нет отзывов"}
            </span>
          </div>
          <div className="bus-line">
            {t.driver} · {t.bus.name}
          </div>
          <span className={t.delay ? "trip-state late" : "trip-state"}>
            {t.delay ? "Задержка " + t.delay + " мин" : phase[t.phase]}
          </span>
        </div>
        <div className="trip-fare">
          <div className="fare-label">
            <strong>{rub(t.price * count)}</strong>
            <small>
              {count === 1 ? "за человека" : count + " × " + rub(t.price)}
            </small>
          </div>
          <span className="vacancy">
            <Armchair size={17} aria-hidden />
            {t.free}{" "}
            {plural(t.free, [
              "свободное место",
              "свободных места",
              "свободных мест",
            ])}
          </span>
          <span className="btn">
            О рейсе <ChevronRight size={17} aria-hidden />
          </span>
        </div>
      </Link>
    </article>
  );
}

function average(a: number[]) {
  return a.length
    ? (a.reduce((x, y) => x + y) / a.length).toFixed(1) + " из 5 · " + a.length
    : "Нет оценок";
}
function Reviews({ t }: any) {
  const a = useAction();
  return (
    <>
      <b>Оценки · {average(t.reviews.map((r: Data) => r.score))}</b>
      {t.reviews.length ? (
        criteria.map((c, i) => (
          <p key={i}>
            {c} ·{" "}
            {average(t.reviews.map((r: Data) => r.ratings[i]).filter(Boolean))}
          </p>
        ))
      ) : (
        <p>Пока нет отзывов</p>
      )}
      {t.answers > 0 && (
        <p>
          На выбранном месте уехали {Math.round((100 * t.same) / t.answers)}% ·
          ответили {t.answers} из {t.boarded}
        </p>
      )}
      <p>Подтверждённых отказов · {t.denied}</p>
      {t.reviews.map((r: Data) => (
        <blockquote key={r.id}>
          {r.score} ★ {r.text}
          <p>{r.reply}</p>
          <button
            className="plain"
            onClick={() => a.run("complaint", { review: r.id })}
          >
            Пожаловаться
          </button>
        </blockquote>
      ))}
      {a.feedback}
    </>
  );
}
export function Trip() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const q = useData(
    "trips/" + id + "/availability?pair=" + (params.get("pair") || ""),
    5000,
  );
  if (!q.data) return <Wait q={q} />;
  if (!q.data.items.length)
    return (
      <Empty icon={Armchair} title="Продажи закрыты">
        <p>
          Этот рейс больше нельзя забронировать. Попробуйте другое время или
          дату.
        </p>
        <Link className="btn" to="/app">
          Найти другие рейсы
        </Link>
        <Link to="/app/orders">Мои поездки</Link>
      </Empty>
    );
  return <Booking items={q.data.items} />;
}

export function Booking({ items, offer }: { items: Data[]; offer?: Data }) {
  const { pathname, search, state } = useLocation();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const u = useContext(Session);
  const a = useAction(),
    release = useAction({ autoRelease: true });
  const stage =
    offer || state?.booking === "checkout"
      ? "checkout"
      : state?.booking === "seats"
        ? "seats"
        : "info";
  const t = items[0],
    id = t.id;
  const requested = Number(params.get("count"));
  const count = Number.isInteger(requested) && requested > 0 ? requested : 1;
  const title = useRef<HTMLHeadingElement>(null);
  const reviewRevision = useRef<number>(0);
  const [pending, setPending] = useState<{ price: number; total: number }>();
  const explicitHold = useRef(false);
  const [chosen, set] = useState<Data[]>(
      offer?.items || state?.resume?.items || [],
    ),
    [list, L] = useState(false),
    [bagsOpen, showBags] = useState(false),
    [hold, H] = useState<Data | undefined>(offer),
    [people, P] = useState<Data[]>(() =>
      offer ? initialisePeople(offer.items, [], u.profile) : [],
    ),
    [seconds, T] = useState(0);
  const grants = useData(stage === "checkout" && u.id ? "personal" : "", 10000);
  useEffect(() => {
    if (!hold) return;
    const tick = () =>
      T(
        Math.max(
          0,
          Math.floor(
            (Date.parse(hold?.expires) - Date.now() - (hold.offset || 0)) /
              1000,
          ),
        ),
      );
    tick();
    const h = setInterval(tick, 1000);
    return () => clearInterval(h);
  }, [hold]);
  const start = t.stops[t.a],
    pair = adjacent(t, count),
    bus = t.bus;
  const edit = (index: number, x: Data) =>
    set(chosen.map((s, i) => (i === index ? { ...s, ...x } : s)));

  const fare = (s: Data) =>
    t.price + bus.bagPrice * ((s.bags || 0) + 2 * (s.large || 0));
  const total = chosen.reduce((v, s) => v + fare(s), 0);
  const conflicts = chosen.filter((s) => t.taken[s.seat]);
  const smallBags = chosen.reduce((sum, s) => sum + (s.bags || 0), 0);
  const largeBags = chosen.reduce((sum, s) => sum + (s.large || 0), 0);
  const shortOnBags =
    t.space !== undefined && smallBags + 2 * largeBags > t.space;
  const invalid =
    conflicts.length > 0 || chosen.length > (bus.limit || 16) || shortOnBags;
  const bags = chosen.reduce((v, s) => v + (s.bags || 0) + (s.large || 0), 0);
  function openBaggage(e: React.MouseEvent<HTMLButtonElement>) {
    e.currentTarget.focus({ preventScroll: true });
    showBags(true);
  }
  const terms = (
    <small className="trip-terms">
      Оплата онлайн. За 2 часа и раньше вернём 95%, позже до отправления — 85%.{" "}
      {bus.limit && <>До {bus.limit} мест в заказе. </>}
      {!!bus.cutoff && <>Бронь закрывается за {bus.cutoff} мин. </>}После
      отправления возвраты рассматривает перевозчик.
    </small>
  );
  const conflict = invalid && (
    <p role="alert" className="alert">
      {conflicts.length
        ? "Места уже недоступны: " +
          conflicts.map((s) => s.seat).join(", ") +
          ". Снимите их с выбора."
        : shortOnBags
          ? "Не хватает места для багажа"
          : "Превышен лимит мест в заказе"}
    </p>
  );

  const unavailable =
    t.error ||
    (count > (bus.limit || 16)
      ? "Слишком много пассажиров для одного заказа"
      : t.free < count
        ? t.free
          ? "Недостаточно свободных мест"
          : "Свободных мест нет"
        : "");
  const canWait =
    !t.error && count <= Math.min(bus.limit || 16, bus.quota?.length || 0);
  const waitLink = (next = false) => (
    <Link
      className="wait-route"
      to={
        "/app/waitlist?" +
        new URLSearchParams({
          trip: String(t.id),
          pair: t.a + "-" + t.b,
          count: String(Math.max(count, chosen.length)),
          bags: String(smallBags),
          large: String(largeBags),
          together: next ? "1" : "0",
        })
      }
    >
      Лист ожидания
    </Link>
  );
  function go(booking: "seats" | "checkout") {
    nav({ pathname, search }, { state: { booking } });
  }
  function back() {
    if (stage === "checkout" && state?.resume)
      nav({ pathname, search }, { replace: true, state: { booking: "seats" } });
    else if (
      stage === "checkout" &&
      state?.authMode &&
      u.id &&
      history.state?.idx >= 2
    )
      nav(-2);
    else if (history.state?.idx) nav(-1);
    else nav("/app");
  }
  useLayoutEffect(() => {
    showBags(false);
    title.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [stage]);
  // Browser history stores only the step. Returning to a page must never
  // create a fresh hold without a new click on Continue.
  useEffect(() => {
    if (stage !== "checkout") {
      setPending(undefined);
      a.clearError();
      if (hold && !a.busy) {
        H(undefined);
        if (Date.parse(hold.expires) > Date.now() + (hold.offset || 0)) {
          release.run(
            "orders/" + hold.id + "/cancel",
            { seatId: hold.first, reason: "Изменение выбора", holdOnly: true },
            undefined,
            "",
          );
        }
      }
      return;
    }
    if (!chosen.length) {
      back();
      return;
    }
    if (!u.id || !pending || a.busy || hold) return;
    setPending(undefined);
    if (
      explicitHold.current &&
      !invalid &&
      !t.error &&
      pending.price === t.price &&
      pending.total === total
    )
      reserve();
  }, [stage, u.id, hold, a.busy]);
  function reserve() {
    a.run(
      "holds",
      {
        trip: t.id,
        a: t.a,
        b: t.b,
        price: t.price,
        total,
        items: chosen,
        linked: params.get("linked"),
      },
      (x) => {
        const received = Date.now();
        const offset = x.now ? Date.parse(x.now) - received : 0;
        H({ ...x, offset, prices: chosen.map(fare) });
        P(initialisePeople(chosen, people, u.profile));
        T(
          Math.max(
            0,
            Math.floor((Date.parse(x.expires) - received - offset) / 1000),
          ),
        );
        scrollTo(0, 0);
      },
      "",
    );
  }

  const heading =
    stage === "info"
      ? "О рейсе"
      : stage === "seats"
        ? "Выбор мест"
        : "Оформление";
  const step = stage === "info" ? 1 : stage === "seats" ? 2 : 3;
  const day = localDate(start, t.delay);
  return (
    <div className="booking">
      <header className="booking-title">
        <button className="plain" onClick={back} disabled={a.busy}>
          <ChevronLeft size={17} /> Назад
        </button>
        <h1 ref={title} tabIndex={-1}>
          {heading}
        </h1>
        <small aria-label={"Шаг " + step + " из 3"}>{step} из 3</small>
      </header>
      {stage === "info" && items.length > 1 && (
        <div className="tabs row">
          {items.map((x: Data) => (
            <Link
              className="btn soft"
              key={x.a + "-" + x.b}
              to={
                "/app/trip/" +
                id +
                "?" +
                new URLSearchParams({
                  ...Object.fromEntries(params),
                  pair: x.a + "-" + x.b,
                })
              }
            >
              {x.stops[x.a].address} → {x.stops[x.b].city}
            </Link>
          ))}
        </div>
      )}

      {stage === "info" && (
        <>
          <TripDetails t={t} carrierReviews={<Reviews t={t} />}>
            <div className="trip-date">
              <small>{day} · местное время</small>
              <small className="trip-clock">
                {t.delay > 0 && <b>Задержка {t.delay} мин · </b>}Обновлено{" "}
                {stamp(t.updated)}
              </small>
            </div>
            <Times t={t} />
          </TripDetails>
          {terms}
          <section className="booking-dock" aria-label="Стоимость поездки">
            {unavailable && (
              <p role="alert" className="alert">
                {unavailable} {canWait && waitLink()}
              </p>
            )}
            <div className="dock-line">
              <div className="dock-price">
                <small>
                  {count === 1 ? "За место" : count + " × " + rub(t.price)}
                </small>
                <strong>{rub(t.price * count)}</strong>
              </div>
              <button
                className="dock-go"
                disabled={!!unavailable}
                onClick={() => go("seats")}
              >
                {count === 1 ? "Выбрать место" : "Выбрать места"}{" "}
                <ArrowRight size={18} />
              </button>
            </div>
          </section>
        </>
      )}
      {stage === "seats" && (
        <>
          <div className="panel stack picking">
            <div className="row seat-heading">
              <b>
                {count > 1
                  ? "Выбрано " + chosen.length + " из " + count
                  : day + " · " + time(start, t.delay)}
              </b>
              <button className="plain" onClick={() => L(!list)}>
                {list ? "Схема" : "Списком"}
              </button>
            </div>
            {count > 1 && (
              <button
                className="soft"
                onClick={() =>
                  set(
                    (pair.length
                      ? pair
                      : bus.rows
                          .flat()
                          .filter((n: number) => n > 0 && !t.taken[n])
                          .slice(0, count)
                    ).map(
                      (seat: number) =>
                        chosen.find((s) => s.seat === seat) || { seat },
                    ),
                  )
                }
              >
                {pair.length
                  ? "Выбрать рядом"
                  : "Рядом нет · предложить отдельно"}
              </button>
            )}
            {canWait && count > 1 && !pair.length && waitLink(true)}
            <Cabin
              bus={bus}
              onBaggage={openBaggage}
              taken={Object.fromEntries(
                Object.entries(t.taken).filter(
                  ([n]) => !chosen.some((s) => s.seat === +n),
                ),
              )}
              list={list}
              selected={chosen.map((s) => s.seat)}
              on={(n: number) =>
                set(
                  chosen.some((s) => s.seat === n)
                    ? chosen.filter((s) => s.seat !== n)
                    : [...chosen, { seat: n }],
                )
              }
            />
          </div>
          <section className="booking-dock" aria-label="Ваш выбор">
            {!release.busy && !hold && conflict}
            {unavailable && !invalid && (
              <p role="alert" className="alert">
                {unavailable}
              </p>
            )}
            {canWait && (shortOnBags || t.free < count) && waitLink()}
            {release.feedback}
            <div className="dock-line">
              <div className="dock-seats">
                <Armchair size={23} />
                <div>
                  <small>{chosen.length ? "Выбрано" : "Свободно"}</small>
                  <b>
                    {chosen.length
                      ? "№ " + chosen.map((s) => s.seat).join(", ")
                      : t.free +
                        " " +
                        plural(t.free, ["место", "места", "мест"])}
                  </b>
                </div>
              </div>
              <button
                className="soft dock-bags"
                aria-haspopup="dialog"
                onClick={openBaggage}
              >
                <BriefcaseBusiness size={19} /> Багаж
                {bags > 0
                  ? " · " + bags
                  : chosen.some((s) => s.hand)
                    ? " ✓"
                    : ""}
              </button>
              <div className="dock-price" aria-live="polite">
                <small>
                  {chosen.length ? (
                    <>
                      <span className="desktop-payment">К оплате</span>
                      <span className="mobile-count">
                        {chosen.length === 1
                          ? "Место № " + chosen[0].seat
                          : chosen.length +
                            " " +
                            plural(chosen.length, ["место", "места", "мест"])}
                      </span>
                    </>
                  ) : (
                    "За место"
                  )}
                </small>
                <strong>{rub(chosen.length ? total : t.price)}</strong>
              </div>
              <button
                className="dock-go"
                disabled={
                  chosen.length < count ||
                  invalid ||
                  a.busy ||
                  release.busy ||
                  !!t.error
                }
                onClick={() => {
                  explicitHold.current = !!u.id;
                  setPending({ price: t.price, total });
                  go("checkout");
                }}
              >
                Продолжить <ArrowRight size={18} />
              </button>
            </div>
          </section>
          {bagsOpen && (
            <Sheet
              title="Багаж и стоимость"
              close={() => showBags(false)}
              footer={
                <>
                  <div aria-live="polite">
                    <small>К оплате</small>
                    <h3>{rub(total)}</h3>
                  </div>
                  <button onClick={() => showBags(false)}>
                    {chosen.length ? "Готово" : "К выбору мест"}
                  </button>
                </>
              }
            >
              <Baggage
                chosen={chosen}
                price={t.price}
                bus={bus}
                fare={fare}
                edit={edit}
              />
              {terms}
            </Sheet>
          )}
        </>
      )}

      {stage === "checkout" && chosen.length > 0 && (
        <div className="stack checkout">
          <CheckoutTrip
            trip={t}
            seats={chosen}
            total={hold?.total ?? total}
            bags={bags}
            seconds={hold ? seconds : undefined}
          />
          {a.retry ? (
            <>
              <Feedback error="Ответ не получен. Повтор отправит те же данные и не создаст вторую бронь." />
              <Button onClick={a.retry}>
                {hold ? "Повторить подтверждение" : "Повторить удержание"}
              </Button>
              <Link to="/app/orders">Проверить мои поездки</Link>
            </>
          ) : !hold ? (
            <>
              {!a.busy && conflict}
              {t.error && (
                <p role="alert" className="alert">
                  {t.error}
                </p>
              )}
              {a.feedback}
              {a.busy ? null : invalid || t.error ? (
                <button onClick={back}>Вернуться к выбору мест</button>
              ) : !u.id ? (
                <Login
                  checkout
                  context={{
                    path: pathname,
                    pair: t.a + "-" + t.b,
                    count,
                    items: chosen,
                    total,
                    linked: params.get("linked"),
                  }}
                  onLogin={() => {
                    explicitHold.current = true;
                  }}
                />
              ) : (
                !pending && (
                  <>
                    {!a.error && (
                      <p>
                        {state?.resume?.total && state.resume.total !== total
                          ? "Цена изменилась. Подтвердите новую стоимость перед оформлением."
                          : "Проверьте выбранные места и стоимость перед оформлением."}
                      </p>
                    )}
                    <button onClick={reserve}>
                      Удержать места на 10 минут
                    </button>
                  </>
                )
              )}
            </>
          ) : !seconds ? (
            <>
              <p role="alert" className="alert">
                Время удержания истекло. Проверьте доступность мест.
              </p>
              <button onClick={back}>Проверить места заново</button>
            </>
          ) : (
            <PassengerForm
              people={people}
              setPeople={P}
              invites={grants.data?.grants || []}
              busy={a.busy}
              review={(edit, close, valid) => {
                if (!reviewRevision.current) reviewRevision.current = t.rev;
                return (
                  <BookingReview
                    trip={t}
                    people={people}
                    chosen={chosen}
                    prices={hold.prices}
                    total={hold.total}
                    seconds={seconds}
                    edit={(index) => {
                      reviewRevision.current = 0;
                      edit(index);
                    }}
                    close={() => {
                      reviewRevision.current = 0;
                      close();
                    }}
                    valid={valid}
                    confirm={() => {
                      if (!valid || a.busy) return;
                      const rev = reviewRevision.current;
                      reviewRevision.current = 0;
                      close();
                      if (
                        Date.parse(hold.expires) <=
                        Date.now() + (hold.offset || 0)
                      ) {
                        T(0);
                        return;
                      }
                      a.run(
                        "orders",
                        {
                          trip: t.id,
                          order: hold.id,
                          people,
                          ...(offer ? { total: hold.total, rev } : {}),
                        },
                        (x) => {
                          // Back can run before the route transition commits.
                          // There is no hold to release after confirmation.
                          H(undefined);
                          nav("/app/orders/" + x.id, { replace: true });
                        },
                        "",
                      );
                    }}
                  />
                );
              }}
            >
              <h2>Стоимость поездки</h2>
              {chosen.map((s, i) => (
                <div className="row" key={s.seat}>
                  <div>
                    <b>
                      № {s.seat} ·{" "}
                      {people[i].token
                        ? "Попутчик по приглашению"
                        : people[i].name || "Пассажир"}
                    </b>
                    <small>{luggage(s)}</small>
                  </div>
                  <b>{rub(hold.prices[i])}</b>
                </div>
              ))}
              <div className="row">
                <b>К оплате</b>
                <h2>{rub(hold.total)}</h2>
              </div>
              {terms}
              {a.feedback}
            </PassengerForm>
          )}
        </div>
      )}
    </div>
  );
}

export function Orders() {
  const { id } = useParams(),
    q = useData(id ? "orders/" + id : "orders?summary=1", id ? 2000 : 15000),
    [copy, C] = useState<any>();
  // A running demo server may predate the compact needsReply field.
  const legacy =
    !id &&
    Array.isArray(q.data) &&
    q.data.some(
      (o: Data) =>
        o.status === "confirmed" &&
        o.people.some((p: Data) => !("needsReply" in p)),
    );
  const live = useData(legacy ? "orders?active=1" : "", 15000);
  const [connected, connect] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => connect(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const denied = [401, 403, 404].includes((q.error as any)?.status);
  useEffect(() => {
    const owner = localStorage.mrAccount;
    const key = "orders" + (id || "");
    let cancelled = false;
    C(undefined);
    if (!owner) return;
    db.then(async (d) => {
      if (owner !== localStorage.mrAccount) return;
      if (denied) {
        // A confirmed loss of access also invalidates the offline list.
        const tx = d.transaction("local", "readwrite");
        for (const k of new Set([key, "orders"])) {
          const entry = await tx.store.get(k);
          if (entry?.owner === owner && entry.at <= q.errorUpdatedAt)
            await tx.store.delete(k);
        }
        await tx.done;
        return;
      }
      if (q.data && !q.isError)
        await d.put(
          "local",
          {
            owner,
            key,
            data: q.data.checkout
              ? {
                  ...q.data,
                  people: q.data.people.map(
                    ({ name, ...person }: Data) => person,
                  ),
                  checkout: { ...q.data.checkout, link: null },
                }
              : q.data,
            at: q.dataUpdatedAt,
          },
          key,
        );
      else {
        const v = await d.get("local", key);
        if (!cancelled && v?.owner === owner && Date.now() - v.at < 43200000)
          C(v);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [q.data, id, denied, q.dataUpdatedAt, q.errorUpdatedAt, q.isError]);
  const x =
    q.data ||
    (copy?.owner === localStorage.mrAccount &&
    copy?.key === "orders" + (id || "")
      ? copy.data
      : undefined);
  if (!x || denied) return <Wait q={q} />;
  const stale =
    !q.data || q.isError || q.isPaused || !connected
      ? q.dataUpdatedAt || copy?.at
      : undefined;
  return (
    <div className="narrow">
      {id ? (
        <Card updated={q.dataUpdatedAt} key={x.id} o={x} cachedAt={stale} />
      ) : (
        <OrderList
          orders={x}
          cachedAt={stale}
          replies={legacy && Array.isArray(live.data) ? live.data : undefined}
        />
      )}
    </div>
  );
}
function Card({
  o,
  cachedAt,
  updated,
}: {
  updated: number;
  o: Data;
  cachedAt?: number;
}) {
  const a = useAction({ hold: o.status === "hold" }),
    t = { ...o.trip, a: o.a, b: o.b };
  const { hash, state } = useLocation();
  const notice = useData(
    state?.notice ? "notices?id=" + state.notice : "",
    10000,
  ).data?.items?.[0];
  useEffect(() => {
    if (!/^#seat-\d+$/.test(hash) || cachedAt) return;
    const frame = requestAnimationFrame(() => {
      const target =
        document.getElementById("reply-" + hash.slice(1)) ??
        document.getElementById(hash.slice(1));
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, cachedAt]);
  const focusOffer = () => {
    const panel = document.querySelector<HTMLElement>(
      ".seat-actions.reply-needed",
    );
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: "center" });
  };
  const reply =
    !cachedAt &&
    o.status === "confirmed" &&
    t.phase !== "done" &&
    o.people.some(needsReply);
  useEffect(() => {
    // The saved ticket may render first, before a live offer is available.
    if (hash !== "#replacement" || !reply) return;
    const handle = requestAnimationFrame(focusOffer);
    return () => cancelAnimationFrame(handle);
  }, [hash, reply]);
  if (o.checkout?.ready && !o.checkout.paid && o.owner)
    return <Checkout updated={updated} offline={!!cachedAt} o={o} />;
  return (
    <div className="ticket-page">
      {notice?.resolution && notice.order_id === o.id && (
        <p className="note" role="status">
          {notice.resolution}
        </p>
      )}
      {reply && (
        <button className="offer-jump" onClick={focusOffer}>
          Замена автобуса · проверить места <ChevronRight size={17} />
        </button>
      )}
      <Ticket
        data={ticketData(o, cachedAt)}
        response={
          !cachedAt &&
          o.status === "confirmed" &&
          t.phase !== "done" && (
            <>
              {o.people.some((p: Data) => p.attendance === "later") && (
                <div className="pass-reminder">
                  <Bell size={18} aria-hidden="true" />
                  <span>
                    {o.people.length > 1
                      ? "Места закреплены за вами."
                      : "Место закреплено за вами."}{" "}
                    За сутки до посадки напомним о поездке.
                  </span>
                </div>
              )}
              {o.people.filter(askAttendance).map((p: Data) => (
                <Attendance key={p.id} o={o} p={p} />
              ))}
            </>
          )
        }
      >
        <Times t={t} />
      </Ticket>
      {o.checkout?.paid && <Refunds o={o} offline={!!cachedAt} />}
      <div className="ticket-actions stack">
        {cachedAt ? (
          <p className="note">
            Вы смотрите сохранённые данные. Для изменений и проверки статуса
            подключитесь к сети.
          </p>
        ) : (
          o.people.map((p: Data) => <Participant key={p.id} p={p} o={o} />)
        )}
        {!cachedAt && <TripPlans order={o} />}
        <TicketDetails order={o} cached={!!cachedAt} />
        {o.status === "hold" && !cachedAt && (
          <button
            onClick={() =>
              a.run("orders/" + o.id + "/cancel", {
                seatId: o.people[0].id,
                reason: "Отмена",
                holdOnly: true,
              })
            }
          >
            Снять удержание
          </button>
        )}
        {a.feedback}
      </div>
    </div>
  );
}
function askAttendance(p: Data) {
  return (
    p.attendance === "ask" &&
    p.active &&
    !p.coming &&
    !p.board &&
    !p.returning &&
    !p.offer
  );
}
function useSeatAction(o: Data, p: Data) {
  const start = o.trip.stops[o.a];
  return useAction({
    seat: p.seat,
    ticket: !!p.ticket,
    trip:
      start.city +
      " → " +
      o.trip.stops[o.b].city +
      " · " +
      localDate(start, o.trip.delay) +
      ", " +
      time(start, o.trip.delay),
  });
}
function Attendance({ o, p }: { o: Data; p: Data }) {
  const a = useSeatAction(o, p);
  return (
    <section className="pass-response" tabIndex={-1} id={"reply-seat-" + p.id}>
      {o.people.length > 1 && <small>Место № {p.seat}</small>}
      <strong>Вы по-прежнему планируете поездку?</strong>
      <p>Сообщите водителю, что поедете. Без ответа бронь сохранится.</p>
      <div className="row">
        <button
          disabled={a.busy}
          onClick={() =>
            a.run("orders/" + o.id + "/attendance", { seatId: p.id })
          }
        >
          Да, поеду
        </button>
        {!o.checkout && (
          <button
            className="plain"
            disabled={a.busy}
            onClick={() =>
              a.run("orders/" + o.id + "/cancel", {
                seatId: p.id,
                reason: "Пассажир отменил поездку",
              })
            }
          >
            {p.ticket ? "Запросить возврат" : "Отменить бронь"}
          </button>
        )}
      </div>
      {a.feedback}
    </section>
  );
}
function Participant({ o, p }: any) {
  const [invite, setInvite] = useState("");
  const [copied, copy] = useState("");
  const a = useSeatAction(o, p),
    [score, S] = useState(5),
    [ratings, R] = useState([0, 0, 0, 0, 0, 0]),
    [text, T] = useState("");
  function run(op: string, x: Data = {}) {
    a.run("orders/" + o.id + "/" + op, { seatId: p.id, ...x });
  }
  return (
    <div
      className={
        "panel stack seat-actions" + (needsReply(p) ? " reply-needed" : "")
      }
      id={"seat-" + p.id}
      tabIndex={-1}
    >
      {o.people.length > 1 && <h3>Место № {p.seat}</h3>}
      {!p.active && (
        <small>{p.absent ? "Отмечена неявка" : "Место освобождено"}</small>
      )}
      {o.status === "confirmed" &&
        o.trip.phase !== "done" &&
        !o.checkout &&
        !p.offer &&
        p.active &&
        !p.board &&
        !askAttendance(p) &&
        !p.returning && (
          <div className="row">
            <button
              className="plain"
              onClick={() =>
                run("cancel", { reason: "Пассажир отменил поездку" })
              }
            >
              Отменить
            </button>
          </div>
        )}
      {p.offer && (
        <>
          <b>
            Замена ·{" "}
            {p.offer.new ? "место № " + p.offer.new : "уточняем варианты"}
          </b>
          {p.offer.vehicleName && (
            <small>
              {p.offer.vehicleName}
              {p.offer.row &&
                " · ряд " +
                  p.offer.row +
                  (p.offer.lastRow ? " (последний)" : "")}
              {p.offer.features && " · " + p.offer.features}
            </small>
          )}
          {needsReply(p) ? (
            <div className="row">
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  onClick={() =>
                    a.run("offers/" + p.id + "/decision", {
                      seatId: p.id,
                      trip: o.trip.id,
                      new: p.offer.new,
                      rev: o.trip.rev,
                      accept: v,
                    })
                  }
                >
                  {v ? "Согласен" : "Отказаться"}
                </button>
              ))}
            </div>
          ) : (
            <p>
              {p.offer.decision === "yes"
                ? "Место согласовано"
                : p.offer.decision === "no"
                  ? "Вы отказались. Прежняя бронь сохранена. Свяжитесь с диспетчером."
                  : p.offer.new && !p.mine && !p.unclaimed
                    ? "Ответ должен дать сам пассажир."
                    : "Нужна сверка"}
            </p>
          )}
        </>
      )}
      {p.unclaimed && o.owner && p.active && o.status === "confirmed" && (
        <button
          className="plain"
          onClick={() =>
            a.run(
              "traveler-link",
              { seatId: p.id },
              (x) => {
                copy("");
                setInvite(location.origin + "/app/invite#" + x.token);
              },
              "",
            )
          }
        >
          Дать доступ попутчику
        </button>
      )}
      {invite && (
        <Sheet title="Приглашение попутчика" close={() => setInvite("")}>
          <p>
            Передайте ссылку попутчику. Она действует сутки и привязана к
            указанной почте.
          </p>
          <label>
            Ссылка на поездку
            <input value={invite} readOnly onFocus={(e) => e.target.select()} />
          </label>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(invite);
                copy("Ссылка скопирована");
              } catch {
                copy("Выделите ссылку и скопируйте вручную");
              }
            }}
          >
            Скопировать ссылку
          </button>
          {copied && <small role="status">{copied}</small>}
        </Sheet>
      )}
      {p.mine && p.board && !p.survey && (
        <Field
          label="Уехали на своём месте?"
          value=""
          options={[
            ["", "Выберите"],
            ["same", "Да"],
            ["agreed", "Пересел добровольно"],
            ["forced", "Пересадили без согласия"],
          ]}
          on={(v: string) => run("survey", { value: v })}
        />
      )}
      {p.mine && p.exit && !p.reviewed && (
        <>
          <h3>Как прошла поездка?</h3>
          <Field
            label="Общая оценка"
            options={[1, 2, 3, 4, 5]}
            value={score}
            on={(v: string) => S(+v)}
          />
          <div className="duo">
            {criteria.map((k, i) => (
              <Field
                key={k}
                label={k}
                options={[[0, "Пропустить"], 1, 2, 3, 4, 5]}
                value={ratings[i]}
                on={(v: string) => R(ratings.map((r, j) => (i === j ? +v : r)))}
              />
            ))}
          </div>
          <Field label="Отзыв" value={text} on={T} />
          <button
            onClick={() =>
              a.run("reviews", { seatId: p.id, score, ratings, text })
            }
          >
            Отправить отзыв
          </button>
        </>
      )}
      {p.reviewed && <small>Спасибо за отзыв</small>}
      {o.code && !p.exit && !p.cancelled && (
        <button
          className="plain"
          onClick={() => a.run("complaint", { seatId: p.id })}
        >
          Меня не посадили
        </button>
      )}
      {a.feedback}
    </div>
  );
}
