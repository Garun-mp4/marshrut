import { readDraft, writeDraft } from "./drafts";
import { useState, useEffect, useImperativeHandle } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  CalendarDays,
  Repeat2,
  Plus,
  ChevronRight,
  ArrowRight,
  BusFront,
  Trash2,
} from "lucide-react";
import { type Data } from "./net";
import { useAction, useData, Wait, today, rub } from "./ui";
import { useDecision } from "./Decision";
import { PlanRoute, PlanDates } from "./PlanFields";
import { Agenda, Patterns } from "./PlanCalendar";
import {
  type Plan,
  routeOf,
  salePairs,
  upcomingRuns,
  conflict,
  instants,
  routeError,
  shiftDay,
  weekday,
  week,
} from "./planning";
import "./planning.css";

export function ViewSchedule({ carrier }: { carrier: number }) {
  const [day, select] = useState(today());
  const q = useData("driver?carrier=" + carrier, 10000);
  if (!q.data) return <Wait q={q} />;
  return (
    <>
      <small>Показаны назначенные выезды. Расписание меняет диспетчер.</small>
      <Agenda
        trips={q.data.filter((t: Data) => t.company === carrier)}
        day={day}
        select={select}
      />
    </>
  );
}

function fresh(d: Data, user: number, day: string, vehicle?: number): Plan {
  const first = d.stops[0],
    last = d.stops.find((x: Data) => x.detail.city !== first?.detail.city);
  return {
    from: day,
    to: shiftDay(day, 6),
    days: [],
    except: [],
    driver: user,
    vehicle: vehicle || Math.max(0, ...d.vehicles.map((x: Data) => x.id)),
    stops: [
      { id: first?.id, time: "09:30", offset: 0 },
      { id: last?.id, time: "13:20", offset: 0 },
    ],
    fares: { "0-1": 145000 },
  };
}
type Draft = { s: Plan; step: number };
function read(key: string): Draft | null {
  const draft = readDraft<Draft>(key);
  const plan = draft?.s;
  if (
    !draft ||
    !plan ||
    ![0, 1, 2].includes(draft.step) ||
    !Array.isArray(plan.stops) ||
    plan.stops.length < 2 ||
    !plan.stops.every((x) => x && typeof x.time === "string") ||
    !plan.fares ||
    !Array.isArray(plan.days) ||
    !Array.isArray(plan.except)
  )
    return null;
  return draft;
}

export function DriverSchedule({ c, user, d, vehicle, backRef, section }: any) {
  const decide = useDecision();
  const [params, setParams] = useSearchParams();
  const storage = "timetable:" + user + ":" + c;
  const [draft, save] = useState<Draft | null>(() => read(storage));
  const [day, select] = useState(today());
  const [templates, toggle] = useState(false);
  const [saved, notice] = useState("");
  const [warning, warn] = useState(false);
  const [stage, go] = useState(
    (vehicle || section === "routes") && !draft ? 0 : -1,
  );
  const requested = d.vehicles.find((v: Data) => v.id === vehicle);
  const [s, set] = useState<Plan>(() => fresh(d, user, today(1), vehicle));
  const ready = d.vehicles.length > 0 && d.stops.length >= 2;
  const rides = d.trips.filter((t: Data) => t.driverId === user);
  const bus = d.vehicles.find((v: Data) => v.id === s.vehicle);
  const stops = s.stops.map(
    (p) => d.stops.find((x: Data) => x.id === p.id)?.detail || {},
  );
  const route = stops.map((p) => p.city).join(" → ");
  const error = routeError(
    { ...s, vehicle: bus?.id },
    stops,
    s.from || today(),
  );
  const pairs = salePairs(s, stops);
  const active = pairs.filter((p) => p.price > 0);
  const invalidPrice = pairs.some((p) => p.price < 0 || p.price > 100000000);
  const fareError = invalidPrice
    ? "Укажите сумму от 0 до 1 000 000 ₽."
    : !active.length
      ? "Откройте хотя бы один участок, указав цену."
      : "";
  const now = today();
  const { days, first, skippedToday } = upcomingRuns(s, stops, now, Date.now());
  const changed =
    !!s.edit &&
    d.patterns.find((p: Data) => p.id === s.edit)?.revision !== s.revision;
  const repeating = !!s.days.length;
  const dates = !s.from
    ? "Укажите дату отправления."
    : changed
      ? "Шаблон изменился. Откройте его заново или сделайте копию."
      : s.edit && !repeating
        ? "У шаблона должен быть хотя бы один день недели. Для разового выезда сделайте копию."
        : repeating && (!s.to || s.to < s.from)
          ? "Укажите окончание периода не раньше начала."
          : !s.edit && s.from < now
            ? "Дата отправления уже прошла."
            : !first
              ? "В указанном периоде нет будущих выездов."
              : !s.edit && instants(s, stops, first)[0] <= Date.now()
                ? "Время отправления уже прошло. Выберите другую дату или время."
                : !s.edit && !error && stage === 2
                  ? conflict(s, stops, days, bus.spec, d.trips)
                  : "";
  const problem =
    error || (stage >= 1 && fareError) || (stage === 2 && dates) || "";
  const period = repeating
    ? s.from + " — " + s.to + " · " + s.days.map((i) => week[i]).join(", ")
    : s.from;
  const action = useAction({
    label: [
      route,
      s.stops[0].time,
      bus?.spec.name,
      period,
      repeating && s.except.length ? "Пропусков " + s.except.length : "",
      active.length === 1 ? rub(active[0].price) : "Тарифов " + active.length,
    ]
      .filter(Boolean)
      .join(" · "),
  });
  function remember(next: Draft | null) {
    save(next);
    warn(!writeDraft(storage, next));
  }
  function change(part: Partial<Plan>) {
    const next = { ...s, ...part };
    if (part.days || "from" in part || "to" in part)
      next.except = next.except.filter(
        (x) => x >= next.from && x <= next.to && next.days.includes(weekday(x)),
      );
    set(next);
    remember({ s: next, step: stage });
    action.clearError();
  }
  function leave() {
    if (action.busy) return;
    go(-1);
    if (params.has("vehicle")) {
      const clean = new URLSearchParams(params);
      clean.delete("vehicle");
      setParams(clean, { replace: true, state: { fromCab: true } });
    }
  }
  function jump(i: number) {
    if (action.busy) return;
    if (i < 0) {
      leave();
      return;
    }
    go(i);
    if (draft && draft.s === s) remember({ s, step: i });
  }
  useImperativeHandle(backRef, () =>
    stage >= 0 && ready ? () => jump(stage - 1) : null,
  );
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [stage]);
  async function start(ride?: Data, pattern?: Data) {
    if (
      draft &&
      !(await decide({
        title: "Заменить черновик?",
        message: "Несохранённые настройки выезда будут потеряны.",
        accept: "Заменить",
        danger: true,
      }))
    )
      return;
    const base = fresh(
      d,
      user,
      day < now ? now : ride ? shiftDay(day, 1) : day,
      params.has("vehicle") ? vehicle : undefined,
    );
    const next = pattern
      ? {
          ...pattern.spec,
          except: pattern.spec.except || [],
          edit: pattern.id,
          revision: pattern.revision,
        }
      : ride
        ? { ...base, vehicle: ride.vehicleId, ...routeOf(ride) }
        : base;
    set(next);
    go(0);
    notice("");
    action.clearError();
    remember({ s: next, step: 0 });
  }
  function publish() {
    const spec = {
      ...s,
      fares: Object.fromEntries(active.map((x) => [x.key, x.price])),
      to: repeating ? s.to : s.from,
      except: repeating ? s.except : [],
    };
    delete spec.edit;
    delete spec.revision;
    action.run(
      s.edit ? "company/revise" : "company/publish",
      { carrier: c, spec, id: s.edit, revision: s.revision },
      (result) => {
        remember(null);
        select(first);
        toggle(!!s.edit || (repeating && !result.count));
        notice(
          s.edit
            ? "Шаблон обновлён"
            : repeating
              ? "Создано выездов в ближайшие 30 дней · " + result.count
              : "Сохранено в учебном расписании",
        );
        go(-1);
        if (params.has("vehicle")) {
          const clean = new URLSearchParams(params);
          clean.delete("vehicle");
          setParams(clean, { replace: true, state: { fromCab: true } });
        }
      },
      "",
    );
  }
  if (stage < 0 || !ready)
    return (
      <>
        <div className="seg plan-mode">
          {["Календарь", "Повторы"].map((title, i) => (
            <button
              key={i}
              aria-pressed={templates === !!i}
              onClick={() => toggle(!!i)}
            >
              {i ? <Repeat2 size={17} /> : <CalendarDays size={17} />}
              {title}
            </button>
          ))}
        </div>
        {saved && (
          <div className="note" role="status">
            {saved}
          </div>
        )}
        {requested && draft && draft.s.vehicle !== vehicle && (
          <button
            className="plan-row panel"
            onClick={async () => {
              if (
                !(await decide({
                  title: "Заменить автобус в черновике?",
                  message: "Маршрут, цены и даты сохранятся.",
                  detail: requested.spec.name + " · версия № " + vehicle,
                  accept: "Заменить",
                }))
              )
                return;
              const next = { ...draft.s, vehicle };
              set(next);
              remember({ s: next, step: 0 });
              go(0);
            }}
          >
            <BusFront />
            <span>
              Применить к черновику
              <small>
                {requested.spec.name} · № {vehicle}
              </small>
            </span>
            <ChevronRight />
          </button>
        )}
        {draft && ready && (
          <div className="panel plan-draft">
            <button
              className="plan-row"
              onClick={() => {
                set(draft.s);
                go(draft.step);
                notice("");
                action.clearError();
              }}
            >
              <CalendarDays />
              <span>
                Продолжить настройку выезда
                <small>
                  Черновик · шаг {draft.step + 1} из 3 · {draft.s.from}
                </small>
              </span>
              <ChevronRight />
            </button>
            <button
              className="round"
              aria-label="Удалить черновик выезда"
              onClick={async () => {
                if (
                  await decide({
                    title: "Удалить черновик выезда?",
                    message: "Несохранённые настройки будут потеряны.",
                    accept: "Удалить",
                    danger: true,
                  })
                )
                  remember(null);
              }}
            >
              <Trash2 size={18} />
            </button>
          </div>
        )}
        {!d.vehicles.length ? (
          <Link
            className="btn"
            to={"/app/driver/cab/garage?carrier=" + c}
            state={{ fromCab: true }}
          >
            Сначала добавьте автобус
          </Link>
        ) : (
          !ready && <p>Попросите администратора добавить остановки.</p>
        )}
        {templates ? (
          <>
            {ready && (
              <button onClick={() => start()}>
                <Plus size={18} />
                Новый выезд
              </button>
            )}
            <Patterns d={d} c={c} edit={(p) => start(undefined, p)} />
          </>
        ) : (
          <Agenda
            day={day}
            select={select}
            trips={rides}
            create={ready ? (ride) => start(ride) : undefined}
          />
        )}
      </>
    );
  return (
    <section className="panel plan-editor stack">
      <div className="plan-head">
        <h2>{s.edit ? "Изменить шаблон" : "Новый выезд"}</h2>
        <button className="plain" disabled={action.busy} onClick={leave}>
          К графику
        </button>
      </div>
      <div className="plan-steps">
        {["Маршрут", "Тарифы", "Даты"].map((x, i) => (
          <button
            key={x}
            aria-current={stage === i ? "step" : undefined}
            disabled={i >= stage || action.busy}
            onClick={() => jump(i)}
          >
            {i + 1} · {x}
          </button>
        ))}
      </div>
      {warning && (
        <p role="alert">Черновик доступен только до ухода со страницы.</p>
      )}
      {stage === 0 ? (
        <PlanRoute {...{ s, change, d, stops, rides }} />
      ) : (
        <>
          <button className="plan-row plan-vehicle" onClick={() => jump(0)}>
            <BusFront />
            <span>
              <b>{route}</b>
              <small>
                {bus?.spec.name} · {s.stops[0].time} — {s.stops.at(-1)?.time}
              </small>
            </span>
            <ChevronRight />
          </button>
          {stage === 1 ? (
            <>
              <h3>Стоимость проезда</h3>
              <small>
                Укажите цену за одно место. Оставьте 0, чтобы закрыть продажу на
                участке.
              </small>
              <div className="plan-list">
                {pairs.map((p) => (
                  <label className="plan-price" key={p.key}>
                    <span>
                      {p.name}
                      <small>
                        {s.stops[p.i].time} — {s.stops[p.j].time} ·{" "}
                        {p.price > 0 ? "Продажа открыта" : "Закрыто"}
                      </small>
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      aria-label={"Тариф " + p.name + ", ₽"}
                      min={0}
                      step="0.01"
                      max={1000000}
                      value={p.price ? p.price / 100 : ""}
                      placeholder="0"
                      onChange={(e) =>
                        change({
                          fares: {
                            ...s.fares,
                            [p.key]: Math.round(Number(e.target.value) * 100),
                          },
                        })
                      }
                    />{" "}
                    ₽
                  </label>
                ))}
              </div>
            </>
          ) : (
            <>
              {d.features && !d.features.includes("schedule") ? (
                <>
                  <label>
                    Дата
                    <input
                      type="date"
                      min={today()}
                      value={s.from}
                      onChange={(e) =>
                        change({ from: e.target.value, days: [] })
                      }
                    />
                  </label>
                  <small>Регулярные рейсы недоступны на текущем тарифе.</small>
                  {repeating && (
                    <button
                      className="soft"
                      onClick={() => change({ days: [], edit: undefined })}
                    >
                      Сделать разовым
                    </button>
                  )}
                </>
              ) : (
                <PlanDates {...{ s, change, days }} />
              )}
              {d.canPublish === false && (
                <small>Для публикации активируйте подписку.</small>
              )}
              {skippedToday && (
                <small role="status">
                  Время выезда сегодня уже прошло. Сегодняшняя дата пропущена.
                </small>
              )}
              <h3>Проверьте выезд</h3>
              <div className="plan-check">
                <b>
                  {bus?.spec.name} · № {s.vehicle}
                </b>
                {s.stops.map((p, i) => (
                  <div key={i}>
                    <b>
                      {p.time}
                      {p.offset > 0 && " +" + p.offset}
                    </b>
                    <span>
                      {stops[i].city}
                      <small>{stops[i].address}</small>
                    </span>
                  </div>
                ))}
                {active.map((p) => (
                  <div key={p.key}>
                    {p.name}
                    <strong>{rub(p.price)}</strong>
                  </div>
                ))}
              </div>
              {s.edit && (
                <>
                  <small>Изменения не затронут опубликованные выезды.</small>
                  <button
                    className="soft"
                    onClick={() =>
                      change({ edit: undefined, revision: undefined })
                    }
                  >
                    Сделать копию
                  </button>
                </>
              )}
            </>
          )}
        </>
      )}
      <div className="work-next stack">
        {problem && (
          <small className="plan-problem" role="alert">
            {problem}
          </small>
        )}
        {action.feedback}
        <div className="plan-controls">
          {stage > 0 && (
            <button
              className="soft"
              disabled={action.busy}
              onClick={() => jump(stage - 1)}
            >
              Назад
            </button>
          )}
          <button
            disabled={
              !!problem ||
              action.busy ||
              (stage === 2 &&
                (d.canPublish === false ||
                  (repeating &&
                    d.features &&
                    !d.features.includes("schedule"))))
            }
            onClick={() => (stage < 2 ? jump(stage + 1) : publish())}
          >
            {stage === 0
              ? "К тарифам"
              : stage === 1
                ? "К датам"
                : s.edit
                  ? "Обновить шаблон"
                  : "Опубликовать в демо"}
            <ArrowRight size={17} />
          </button>
        </div>
      </div>
    </section>
  );
}
