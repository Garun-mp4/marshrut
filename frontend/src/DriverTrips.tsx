import { Link } from "react-router-dom";
import { ArrowRight, BusFront, ChevronRight, CalendarDays } from "lucide-react";
import { useState } from "react";
import type { Data } from "./net";
import { localDate, phase, rub, time, today } from "./ui";

export function DriverTrips({
  items,
  details,
}: {
  items: Data[];
  details?: boolean;
}) {
  const [day, pick] = useState("");
  const current = items.filter((t) => t.phase !== "ready");
  const scheduled = items.filter((t) => t.phase === "ready");
  const days = [...new Set(scheduled.map((t) => t.day as string))];
  const chosen = days.includes(day) ? day : "";
  const dayLabel = (s: string) =>
    s === today()
      ? "Сегодня"
      : s === today(1)
        ? "Завтра"
        : new Date(s).toLocaleDateString("ru", {
            weekday: "short",
            timeZone: "UTC",
          });
  function ride(t: Data) {
    const first = t.stops[0],
      last = t.stops.at(-1);
    return (
      <Link
        to={"/app/driver/" + t.id}
        key={t.id}
        className={"ticket duty" + (t.phase !== "ready" ? " live" : "")}
      >
        <div className="duty-caption">
          <span>
            {phase[t.phase]}
            {t.delay > 0 && " · +" + t.delay + " мин"}
          </span>
          <small>Рейс № {t.id}</small>
        </div>
        <div className="duty-route">
          {[first, last].map((stop, j) => (
            <div key={j}>
              <b>{time(stop, t.delay)}</b>
              <strong>{stop.city}</strong>
              <small>{stop.address}</small>
              {(t.phase !== "ready" ||
                localDate(stop, t.delay) !== localDate(first)) && (
                <small>{localDate(stop, t.delay)}</small>
              )}
            </div>
          ))}
          <ArrowRight size={18} />
        </div>
        {details && (
          <small>
            {t.stops.map((s: Data) => s.city).join(" → ")} · от{" "}
            {rub(Math.min(...(Object.values(t.fares) as number[])))}
          </small>
        )}
        <div className="duty-open">
          <span>
            <BusFront size={17} />
            {t.bus.name}
          </span>
          <b>
            Ведомость
            <ChevronRight size={17} />
          </b>
        </div>
      </Link>
    );
  }
  return (
    <section className="duty-list">
      <h1>Мои рейсы</h1>
      {current.length > 0 && (
        <section className="duty-day">
          <h2>В работе</h2>
          {current.map(ride)}
        </section>
      )}
      {!items.length && (
        <div className="panel">
          <CalendarDays />
          <h2>Нет назначенных рейсов</h2>
          <small>Здесь появятся рейсы, которые вам назначит диспетчер.</small>
        </div>
      )}
      {days.length > 1 && (
        <div role="group" aria-label="Дни выезда" className="duty-days">
          {["", ...days].map((d) => (
            <button
              key={d}
              aria-pressed={d === chosen}
              onClick={(e) => {
                pick(d);
                e.currentTarget.scrollIntoView({
                  block: "nearest",
                  inline: "nearest",
                });
              }}
            >
              {d ? (
                <>
                  <span>{dayLabel(d)}</span>
                  <b>
                    {new Date(d).toLocaleDateString("ru", {
                      day: "numeric",
                      month: "short",
                      timeZone: "UTC",
                    })}
                  </b>
                </>
              ) : (
                <>
                  <CalendarDays size={17} />
                  Все дни
                </>
              )}
            </button>
          ))}
        </div>
      )}
      {days
        .filter((d) => !chosen || chosen === d)
        .map((d) => (
          <section key={d} className="duty-day">
            <h2>
              {dayLabel(d)} ·{" "}
              {new Date(d).toLocaleDateString("ru", {
                day: "numeric",
                month: "long",
                timeZone: "UTC",
              })}
            </h2>
            {scheduled.filter((t) => t.day === d).map(ride)}
          </section>
        ))}
    </section>
  );
}
