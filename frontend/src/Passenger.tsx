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
  BusFront,
  Star,
  Armchair,
  MapPin,
  BriefcaseBusiness,
  Check,
} from "lucide-react";
import { Baggage, Sheet, TripDetails, CheckoutTrip } from "./TripDetails";
import { PassengerDriver } from "./DriverCard";
import { type Data, db } from "./net";
import {
  useAction,
  useData,
  Wait,
  Login,
  Title,
  Session,
  Field,
  Tick,
  Cabin,
  Point,
  time,
  localDate,
  rub,
  today,
  date,
  stamp,
  TripName,
  Identity,
  blank,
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
let returnToResult:
  { key: string; filter: Data; id: string; top: number } | undefined;
export function Search() {
  const { key } = useLocation();
  const [p, set] = useSearchParams(),
    from = p.get("from") || "Астрахань",
    to = p.get("to") || "Кизляр",
    day = p.get("date") || today(),
    count = +(p.get("count") || 1);
  const [filter, F] = useState<Data>(() =>
    returnToResult?.key === key ? returnToResult.filter : {},
  );
  const q = useData(
    "trips?" +
      new URLSearchParams({
        from,
        to,
        date: day,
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
    set(
      {
        from,
        to,
        date: day,
        count: String(count),
        ...(p.has("driver") ? { driver: p.get("driver")! } : {}),
        ...(p.has("linked") ? { linked: p.get("linked")! } : {}),
        ...x,
      },
      { replace: true },
    );
  };
  const cities = useData("cities").data || ["Астрахань", "Кизляр", "Махачкала"];
  const items: Data[] = (q.data?.items || []).filter(
    (t: Data) =>
      (!filter.next || adjacent(t, count).length) &&
      (!filter.max || t.price <= filter.max * 100) &&
      (!filter.time || time(t.stops[t.a], t.delay) >= filter.time) &&
      (!filter.stop || t.stops[t.a].address === filter.stop),
  );
  return (
    <>
      <Title small="Междугородние поездки">Куда поедем?</Title>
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
        <button onClick={() => q.refetch()}>Найти рейсы</button>
      </div>
      <div className="row tabs">
        {[0, 1, 2].map((n, i) => (
          <button
            key={i}
            className={day === today(n) ? "dark" : "white"}
            onClick={() => change({ date: today(n) })}
          >
            {["Сегодня", "Завтра", date(today(2))][i]}
          </button>
        ))}
        <button
          className="plain right"
          onClick={() => F({ ...filter, open: !filter.open })}
        >
          Фильтры {filter.open ? "−" : "+"}
        </button>
      </div>
      {filter.open && (
        <div className="panel formgrid">
          {["time", "max", "stop"].map((k, i) => (
            <Field
              key={k}
              label={["Не раньше", "Цена за место до, ₽", "Посадка"][i]}
              type={i ? "number" : "time"}
              value={filter[k]}
              options={
                i === 2
                  ? [
                      ["", "Все точки"],
                      ...new Set(
                        q.data?.items.map((t: Data) => t.stops[t.a].address),
                      ),
                    ]
                  : null
              }
              on={(v: any) => F({ ...filter, [k]: v })}
            />
          ))}
          <Tick
            value={filter.next}
            on={(v: boolean) => F({ ...filter, next: v })}
          >
            Только рядом
          </Tick>
          <button className="plain" onClick={() => F({})}>
            Сбросить
          </button>
        </div>
      )}
      {!q.data ? (
        <Wait q={q} />
      ) : !items.length ? (
        <div className="panel stack">
          <h2 className="empty-search" tabIndex={-1}>
            Подходящих рейсов нет
          </h2>
          <p>Попробуйте изменить дату или фильтры.</p>
          {q.data.nearest.map((s: string) => (
            <button key={s} onClick={() => change({ date: s })}>
              {date(s)}
            </button>
          ))}
        </div>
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
                  filter,
                  id: card.id,
                  top: card.getBoundingClientRect().top,
                };
              }}
            />
          </div>
        ))
      )}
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

function Times({ t }: any) {
  const a = t.stops[t.a],
    b = t.stops[t.b],
    minutes = Math.round((Date.parse(b.at) - Date.parse(a.at)) / 60000);
  const localDay = (stop: Data) =>
    new Date(Date.parse(stop.at) + (t.delay || 0) * 60000).toLocaleDateString(
      "ru",
      { day: "numeric", month: "long", timeZone: stop.zone },
    );
  const arrival = localDay(b);
  return (
    <div className="times">
      {[a, b].map((stop, i) => (
        <div key={i} className="endpoint">
          <strong>{time(stop, t.delay)}</strong>
          <b>{stop.city}</b>
          {i === 1 && arrival !== localDay(a) && (
            <small className="arrival-day">{arrival}</small>
          )}
          <small>{stop.address.replace(/, (?!.*,)/, ",\u00a0")}</small>
        </div>
      ))}
      <div className="duration">
        {[
          minutes >= 60 && Math.floor(minutes / 60) + " ч",
          minutes % 60 > 0 && (minutes % 60) + " мин",
        ]
          .filter(Boolean)
          .join(" ")}
        <div className="route-line" aria-hidden>
          <BusFront size={16} />
        </div>
      </div>
    </div>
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
            onClick={() => {
              const text = prompt("Что произошло?");
              if (text) a.run("complaint", { review: r.id, text });
            }}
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
      <>
        <Title back="/app">Продажи закрыты</Title>
        <Link to="/app">Найти другие рейсы</Link>
      </>
    );
  return <Booking items={q.data.items} />;
}

function Booking({ items }: { items: Data[] }) {
  const { pathname, search, state } = useLocation();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const u = useContext(Session);
  const a = useAction(),
    release = useAction();
  const stage =
    state?.booking === "checkout"
      ? "checkout"
      : state?.booking === "seats"
        ? "seats"
        : "info";
  const t = items[0],
    id = t.id;
  const requested = Number(params.get("count"));
  const count = Number.isInteger(requested) && requested > 0 ? requested : 1;
  const title = useRef<HTMLHeadingElement>(null);
  const [pending, setPending] = useState<{ price: number; total: number }>();
  const [chosen, set] = useState<Data[]>([]),
    [list, L] = useState(false),
    [bagsOpen, showBags] = useState(false),
    [hold, H] = useState<Data>(),
    [people, P] = useState<Data[]>([]),
    [seconds, T] = useState(0);
  const grants = useData(stage === "checkout" && u.id ? "personal" : "", 10000);
  useEffect(() => {
    if (!hold) return;
    const tick = () =>
      T(
        Math.max(
          0,
          Math.floor((Date.parse(hold?.expires) - Date.now()) / 1000),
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
  const person = (index: number, x: Data) =>
    P(people.map((s, i) => (i === index ? { ...s, ...x } : s)));
  const fare = (s: Data) =>
    t.price + bus.bagPrice * ((s.bags || 0) + 2 * (s.large || 0));
  const total = chosen.reduce((v, s) => v + fare(s), 0);
  const conflicts = chosen.filter((s) => t.taken[s.seat]);
  const invalid = conflicts.length > 0 || chosen.length > (bus.limit || 16);
  const bags = chosen.reduce((v, s) => v + (s.bags || 0) + (s.large || 0), 0);
  function openBaggage(e: React.MouseEvent<HTMLButtonElement>) {
    e.currentTarget.focus({ preventScroll: true });
    showBags(true);
  }
  const terms = (
    <small className="trip-terms">
      {t.payment}.{" "}
      {bus.cancelMinutes
        ? "Самостоятельная отмена не позднее чем за " +
          bus.cancelMinutes +
          " мин до посадки."
        : "До посадки можно отменить поездку."}{" "}
      {bus.limit && <>До {bus.limit} мест в заказе. </>}
      {!!bus.cutoff && <>Бронь закрывается за {bus.cutoff} мин. </>}При выданном
      билете потребуется подтверждение перевозчика.
    </small>
  );
  const conflict = invalid && (
    <p role="alert" className="alert">
      {conflicts.length
        ? "Места уже недоступны: " +
          conflicts.map((s) => s.seat).join(", ") +
          ". Снимите их с выбора."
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
  function go(booking: "seats" | "checkout") {
    nav({ pathname, search }, { state: { booking } });
  }
  function back() {
    if (history.state?.idx) nav(-1);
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
      if (hold && !a.busy) {
        H(undefined);
        if (Date.parse(hold.expires) > Date.now()) {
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
        H(x);
        P(
          chosen.map((s, i) => ({
            ...blank,
            ...(!i ? u.profile : {}),
            self: !i,
            ...people.find((p) => p.seat === s.seat),
            seat: s.seat,
          })),
        );
        T(Math.max(0, Math.floor((Date.parse(x.expires) - Date.now()) / 1000)));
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
                {unavailable}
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
                      <span className="desktop-payment">При посадке</span>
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
                    <small>При посадке</small>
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
          {!hold ? (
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
                <Login checkout />
              ) : (
                !pending && (
                  <>
                    {!a.error && (
                      <p>
                        Проверьте выбранные места и стоимость перед оформлением.
                      </p>
                    )}
                    <button onClick={reserve}>Удержать места на 5 минут</button>
                  </>
                )
              )}
            </>
          ) : !seconds ? (
            <button onClick={back}>Проверить места заново</button>
          ) : (
            <>
              {people.map((p, i) => (
                <section className="stack panel" key={p.seat}>
                  <h3>Место № {p.seat}</h3>
                  <TravellerChoice
                    passenger={p}
                    invites={grants.data?.grants || []}
                    onChange={(next) =>
                      P(people.map((old, j) => (i === j ? next : old)))
                    }
                  />
                  {!p.token && (
                    <>
                      <Identity p={p} set={(x: Data) => person(i, x)} />
                      {p.self ? (
                        <Tick
                          value={p.save}
                          on={(v: boolean) => person(i, { save: v })}
                        >
                          Сохранить мои данные в профиле
                        </Tick>
                      ) : (
                        <Tick
                          value={p.consent}
                          on={(v: boolean) => person(i, { consent: v })}
                        >
                          Я получил разрешение или представляю ребёнка
                        </Tick>
                      )}
                    </>
                  )}
                </section>
              ))}
              <section className="panel stack checkout-summary">
                <h2>Проверьте заказ</h2>
                {chosen.map((s, i) => (
                  <div className="row" key={s.seat}>
                    <div>
                      <b>
                        № {s.seat} ·{" "}
                        {people[i].token
                          ? "Попутчик по приглашению"
                          : people[i].name || "Пассажир"}
                      </b>
                      <small>
                        {[
                          s.hand && "Ручная кладь",
                          s.bags > 0 && "до 10 кг × " + s.bags,
                          s.large > 0 && "до 20 кг × " + s.large,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Без багажа"}
                      </small>
                    </div>
                    <b>{rub(fare(s))}</b>
                  </div>
                ))}
                <div className="row">
                  <b>При посадке</b>
                  <h2>{rub(hold.total)}</h2>
                </div>
                {terms}
                {a.feedback}
                <button
                  disabled={a.busy}
                  onClick={() =>
                    a.run(
                      "orders",
                      { trip: t.id, order: hold.id, people },
                      (x) => nav("/app/orders/" + x.id, { replace: true }),
                      "",
                    )
                  }
                >
                  Забронировать
                </button>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
function TravellerChoice({
  passenger,
  invites,
  onChange,
}: {
  passenger: Data;
  invites: Data[];
  onChange: (next: Data) => void;
}) {
  const user = useContext(Session);
  // Only the active passenger's data goes into the order.
  const drafts = useRef<{ me?: Data; other?: Data }>({});
  const current = passenger.token || (passenger.self ? "me" : "other");
  const choices = [
    ["me", "Я"],
    ["other", "Другой пассажир"],
    ...invites
      .filter((g) => g.ready)
      .map((g) => [g.token, "По приглашению · " + g.token.slice(-4)]),
  ];
  function choose(value: string) {
    if (!passenger.token)
      drafts.current[passenger.self ? "me" : "other"] = passenger;
    const seat = passenger.seat;
    if (value === "me")
      onChange(
        drafts.current.me ?? { ...blank, ...user.profile, seat, self: true },
      );
    else if (value === "other")
      onChange(drafts.current.other ?? { ...blank, seat, self: false });
    else onChange({ seat, token: value, self: false });
  }
  return (
    <fieldset className="traveller-choice">
      <legend>Кто едет</legend>
      <div>
        {choices.map(([value, label]) => (
          <label key={value}>
            <input
              type="radio"
              name={"traveller-" + passenger.seat}
              value={value}
              checked={value === current}
              onChange={() => choose(value)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const states: Data = {
  hold: "Удержание",
  waiting: "Проверяем бронь",
  confirmed: "Бронь подтверждена",
  expired: "Срок истёк",
  cancelled: "Отменено",
  absent: "Неявка",
};
export function Orders() {
  const { id } = useParams(),
    q = useData("orders" + (id ? "/" + id : ""), 5000),
    [copy, C] = useState<any>();
  useEffect(() => {
    const owner = localStorage.mrAccount;
    const key = "orders" + (id || "");
    let cancelled = false;
    C(undefined);
    if (!owner) return;
    db.then(async (d) => {
      if (q.data && owner === localStorage.mrAccount)
        await d.put("local", { owner, key, data: q.data, at: Date.now() }, key);
      else {
        const v = await d.get("local", key);
        if (!cancelled && v?.owner === owner && Date.now() - v.at < 43200000)
          C(v);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [q.data, id]);
  const x =
    q.data ||
    (copy?.owner === localStorage.mrAccount &&
    copy?.key === "orders" + (id || "")
      ? copy.data
      : undefined);
  if (!x) return <Wait q={q} />;
  return (
    <div className="narrow">
      <Title back={id ? "/app/orders" : "/app"}>
        {id ? "Ваша поездка" : "Мои поездки"}
      </Title>
      {!q.data && copy && <p>Копия · {stamp(copy.at)}</p>}
      {id ? (
        <Card key={x.id} o={x} />
      ) : x.length ? (
        x.map((o: Data) => (
          <Link
            className="panel stack ticket"
            key={o.id}
            to={"/app/orders/" + o.id}
          >
            <small>
              {localDate(o.trip.stops[o.a], o.trip.delay)} · {states[o.status]}
            </small>
            <h2>
              <TripName t={{ ...o.trip, a: o.a, b: o.b }} />
            </h2>
            <b>
              {o.code} · {rub(o.total)} <ChevronRight />
            </b>
          </Link>
        ))
      ) : (
        <Link className="panel stack ticket" to="/app">
          <h2>Здесь появятся ваши брони</h2>
          <span className="action-text">
            Найти рейс <ChevronRight size={17} />
          </span>
        </Link>
      )}
    </div>
  );
}
function Card({ o }: any) {
  const a = useAction(),
    t = { ...o.trip, a: o.a, b: o.b },
    s = t.stops[o.a],
    due = o.people.reduce(
      (sum: number, p: Data) => sum + (p.active && !p.paid ? p.fare : 0),
      0,
    );
  return (
    <div className="panel stack">
      <div className="success">
        <Check /> {states[o.status]}
      </div>
      <h2>
        <TripName t={t} />
      </h2>
      <b>
        {localDate(s, t.delay)} ·{" "}
        {t.delay ? "Задержка " + t.delay + " мин" : phase[t.phase]}
      </b>
      <Times t={t} />
      {o.code && (
        <div className="code">
          <small>Код брони</small>
          <strong>{o.code}</strong>
        </div>
      )}
      {o.people.map((p: Data) => (
        <Participant key={p.id} p={p} o={o} />
      ))}
      <div className="row">
        <b>{o.status === "confirmed" ? "К оплате при посадке" : "Стоимость"}</b>
        <h2>{rub(due)}</h2>
      </div>
      {due !== o.total && <small>Стоимость поездки · {rub(o.total)}</small>}
      <Point stop={s} />
      <b>
        {t.bus.name} · {t.driver}
      </b>
      <details>
        <summary>Профиль водителя</summary>
        <PassengerDriver trip={t.id} />
      </details>
      <p>
        {t.carrier} · диспетчер{" "}
        <a href={"tel:" + t.contact.replace(/[^+0-9]/g, "")}>{t.contact}</a>
      </p>
      <small>
        Код брони не заменяет билет. Время указано по месту посадки.
      </small>
      <details>
        <summary>История изменений</summary>
        <p>{stamp(o.created)} · Создание</p>
        {o.history.map((h: Data, i: number) => (
          <p key={i}>
            {stamp(h.at)} ·{" "}
            {h.text ||
              (
                {
                  before: "Через час отправление",
                  exitSoon: "До выхода около 15 минут",
                  confirmed: "СМС о подтверждении",
                  cancel: "СМС об отмене",
                  vehicle: "Смена автобуса",
                  extend: "Продление",
                  exit: "Оцените поездку",
                  offer: "Новое предложение",
                  expired: "Срок истёк",
                  delay: "Задержка",
                  assign: "Водитель",
                  point: "Посадка",
                  replacement: "Замена",
                  arrive: "Прибытие",
                  depart: "Выезд",
                } as Data
              )[h.kind]}
          </p>
        ))}
      </details>
      {o.code && (
        <Link to={"/app?linked=" + o.id}>
          Добавить поездку на другом участке
        </Link>
      )}
      {o.status === "hold" && (
        <button
          onClick={() =>
            a.run("orders/" + o.id + "/cancel", {
              seatId: o.people[0].id,
              reason: "Отмена",
            })
          }
        >
          Снять удержание
        </button>
      )}
      {a.feedback}
    </div>
  );
}
function Participant({ o, p }: any) {
  const a = useAction(),
    [score, S] = useState(5),
    [ratings, R] = useState([0, 0, 0, 0, 0, 0]),
    [text, T] = useState("");
  function run(op: string, x: Data = {}) {
    a.run("orders/" + o.id + "/" + op, { seatId: p.id, ...x });
  }
  return (
    <div className="inset stack">
      <div className="row">
        <h3>
          <Armchair size={21} /> Место № {p.seat}
        </h3>
        <b title="Код пассажира">{p.code}</b>
      </div>
      <small>
        {p.units
          ? "Багаж · " + p.bags + " обычных, " + p.large + " больших"
          : "Без чемодана"}
        {p.hand ? " · ручная кладь" : ""} · {rub(p.fare)}
      </small>
      <b>
        {p.cancelled
          ? "Отменено"
          : p.returning
            ? "Ожидает возврата"
            : p.absent
              ? "Неявка"
              : p.exit
                ? "Поездка завершена"
                : p.board
                  ? "В салоне"
                  : p.coming
                    ? "Поеду"
                    : ""}{" "}
        {p.paid ? " · Оплачено" : ""}
      </b>
      {o.status === "confirmed" && p.active && !p.board && !p.returning && (
        <div className="row">
          <button disabled={p.coming} onClick={() => run("attendance")}>
            Поеду
          </button>
          <button
            className="plain"
            onClick={() =>
              confirm("Отменить место № " + p.seat + "?") &&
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
          {p.offer.decision === "pending" &&
          p.offer.new &&
          (p.mine || p.unclaimed) ? (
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
                  : "Нужна сверка"}
            </p>
          )}
        </>
      )}
      {p.unclaimed && o.owner && p.active && o.status === "confirmed" && (
        <button
          className="plain"
          onClick={() => {
            const phone = prompt("Номер попутчика для проверки");
            if (phone)
              a.run(
                "traveler-link",
                { seatId: p.id, phone },
                (x) =>
                  prompt(
                    "Ссылка на личную поездку на сутки",
                    location.origin + "/app/invite#" + x.token,
                  ),
                "",
              );
          }}
        >
          Дать доступ попутчику
        </button>
      )}
      {p.ticket && (
        <p>
          Билет перевозчика · {p.ticket}
          {p.cancelled ? " · возвращён" : ""}
        </p>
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
      {o.code && !p.exit && (
        <button
          className="plain"
          onClick={() => {
            const text = prompt("Опишите ситуацию");
            if (text) a.run("complaint", { seatId: p.id, text });
          }}
        >
          Меня не посадили
        </button>
      )}
      {a.feedback}
    </div>
  );
}
