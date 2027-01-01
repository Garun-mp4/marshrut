import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Plus,
  Repeat2,
  BusFront,
  Copy,
  ArrowRight,
} from "lucide-react";
import { Link } from "react-router-dom";
import { type Data } from "./net";
import { phase, time, today, rub, useAction, localDate } from "./ui";
import { plural } from "./profileTools";
import { week, weekday, monthGrid, labelDay } from "./planning";

export function Calendar({
  day,
  choose,
  trips,
}: {
  day: string;
  choose: (s: string) => void;
  trips: Data[];
}) {
  const dates = monthGrid(day);
  const now = today();
  const title = new Date(day).toLocaleDateString("ru", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const counts = new Map<string, number>();
  for (const t of trips) counts.set(t.day, (counts.get(t.day) || 0) + 1);
  return (
    <section className="panel plan-month" aria-label="Календарь выездов">
      <div className="plan-head">
        <h2 aria-live="polite">{title}</h2>
        <button type="button" className="plain" onClick={() => choose(now)}>
          Сегодня
        </button>
        <button
          aria-label="Предыдущий месяц"
          onClick={() => choose(monthGrid(day, -1)[0])}
        >
          <ChevronLeft />
        </button>
        <button
          aria-label="Следующий месяц"
          onClick={() => choose(monthGrid(day, 1)[0])}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="month-grid">
        {week.map((name) => (
          <small key={name}>{name}</small>
        ))}
        {dates.map((date, i) => {
          const count = counts.get(date) || 0;
          return (
            <button
              key={date}
              style={i ? undefined : { gridColumnStart: weekday(date) + 1 }}
              aria-label={
                labelDay(date) +
                " · " +
                (count
                  ? count + " " + plural(count, ["выезд", "выезда", "выездов"])
                  : "нет выездов")
              }
              aria-pressed={day === date}
              aria-current={date === now ? "date" : undefined}
              onClick={() => choose(date)}
            >
              <span>{i + 1}</span>
              {count > 0 && (
                <span className="day-dots" aria-hidden>
                  {Array.from({ length: Math.min(3, count) }, (_, n) => (
                    <i key={n} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function Agenda({
  trips,
  day,
  select,
  create,
}: {
  trips: Data[];
  day: string;
  select: (v: string) => void;
  create?: (t?: Data) => void;
}) {
  const rides = trips.filter((t) => t.day === day);
  const next = trips
    .filter((t) => t.day > day)
    .sort((a, b) => a.day.localeCompare(b.day))[0];
  return (
    <>
      <Calendar day={day} choose={select} trips={trips} />
      <div className="plan-head">
        <div>
          <h2>
            {day === today()
              ? "Сегодня"
              : day === today(1)
                ? "Завтра"
                : labelDay(day)}
          </h2>
          <small>
            {day === today() || day === today(1) ? labelDay(day) + " · " : ""}
            {rides.length
              ? rides.length +
                " " +
                plural(rides.length, ["выезд", "выезда", "выездов"])
              : "Нет выездов"}
          </small>
        </div>
        {create && (
          <button onClick={() => create()}>
            <Plus size={18} />
            Новый выезд
          </button>
        )}
      </div>
      {!rides.length && next && (
        <button className="plan-row panel" onClick={() => select(next.day)}>
          <CalendarDays />
          <span>
            Ближайший выезд
            <small>
              {labelDay(next.day)} · {time(next.stops[0], next.delay)}
            </small>
          </span>
          <ChevronRight />
        </button>
      )}
      {rides.map((t) => {
        const first = t.stops[0],
          last = t.stops.at(-1);
        return (
          <article key={t.id} className="panel plan-ride">
            <div className="row">
              <small>
                № {t.id} · {phase[t.phase]}
                {t.delay > 0 && " · +" + t.delay + " мин"}
              </small>
              {create && (
                <button className="plain" onClick={() => create(t)}>
                  <Copy size={16} />
                  Повторить
                </button>
              )}
            </div>
            <div className="plan-run">
              <strong>{time(first, t.delay)}</strong>
              <span>{first.city}</span>
              <ArrowRight size={17} />
              <span>{last.city}</span>
              <strong>{time(last, t.delay)}</strong>
            </div>
            {localDate(first, t.delay) !== localDate(last, t.delay) && (
              <small>Прибытие {localDate(last, t.delay)} · время местное</small>
            )}
            <small>{t.stops.map((p: Data) => p.address).join(" → ")}</small>
            {t.stops.length > 2 && (
              <small>{t.stops.map((p: Data) => p.city).join(" → ")}</small>
            )}
            <div className="plan-foot">
              <small>
                <BusFront size={16} /> {t.bus.name} ·{" "}
                <span style={{ whiteSpace: "nowrap" }}>
                  от {rub(Math.min(...(Object.values(t.fares) as number[])))}
                </span>
              </small>
              <Link to={"/app/driver/" + t.id}>
                Ведомость <ChevronRight size={16} />
              </Link>
            </div>
          </article>
        );
      })}
    </>
  );
}

function PatternControls({
  c,
  p,
  edit,
  route,
}: {
  c: number;
  p: Data;
  edit: (p: Data) => void;
  route: string;
}) {
  const action = useAction({
    label: "№ " + p.id + " · " + p.spec.stops[0].time + " · " + route,
  });
  return (
    <>
      <div className="plan-controls">
        <button className="soft" disabled={action.busy} onClick={() => edit(p)}>
          Изменить
        </button>
        <button
          disabled={action.busy}
          className="plain"
          onClick={() =>
            action.run("company/pause", {
              carrier: c,
              id: p.id,
              paused: !p.paused,
              revision: p.revision,
            })
          }
        >
          {p.paused ? "Возобновить" : "Пауза"}
        </button>
      </div>
      {action.feedback}
    </>
  );
}

export function Patterns({
  d,
  c,
  edit,
}: {
  d: Data;
  c: number;
  edit: (p: Data) => void;
}) {
  return (
    <>
      {!d.patterns.length && (
        <div className="panel stack">
          <Repeat2 />
          <h2>Нет повторяющихся рейсов</h2>
          <p>
            При создании выезда выберите дни недели и дату окончания. Здесь
            можно будет изменить или приостановить повторы.
          </p>
        </div>
      )}
      {d.patterns.map((p: Data) => {
        const s = p.spec;
        const route = s.stops
          .map(
            (stop: Data) =>
              d.stops.find((x: Data) => x.id === stop.id)?.detail.city,
          )
          .join(" → ");
        return (
          <section className="panel stack pattern" key={p.id}>
            <small>
              {p.paused
                ? "На паузе"
                : s.to < today()
                  ? "Завершён"
                  : "По расписанию"}{" "}
              · № {p.id}
            </small>
            <h3>
              {s.stops[0].time} · {route}
            </h3>
            <span>
              {d.vehicles.find((v: Data) => v.id === s.vehicle)?.spec.name}
            </span>
            <div className="plan-week">
              {week.map((name, i) => (
                <span key={i} className={s.days.includes(i) ? "on" : ""}>
                  {name}
                </span>
              ))}
            </div>
            <small>
              {new Date(s.from).toLocaleDateString("ru", { timeZone: "UTC" })} —{" "}
              {new Date(s.to).toLocaleDateString("ru", { timeZone: "UTC" })}
            </small>
            {(!d.features || d.features.includes("schedule")) && (
              <PatternControls {...{ c, p, edit, route }} />
            )}
          </section>
        );
      })}
      {d.patterns.length > 0 && (
        <small>
          Пауза и изменения действуют только на будущие публикации. Уже
          назначенные выезды остаются в календаре.
        </small>
      )}
    </>
  );
}
