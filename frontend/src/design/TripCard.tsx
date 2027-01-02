import type { ReactNode } from "react";
import {
  BadgeCheck,
  ChevronRight,
  CircleCheck,
  Clock3,
  MapPin,
  Star,
} from "lucide-react";
import { Times, tripDuration } from "../Times";
import { plural } from "../profileTools";
import type { Data } from "../net";
import { rub } from "./format";
import "./tripCard.css";

function Vacancy({ free, bus }: { free: number; bus: Data }) {
  const total =
    bus.count ?? bus.rows.flat().filter((n: number) => n > 0).length;
  const capacity = total + " " + plural(total, ["места", "мест", "мест"]);

  return (
    <span
      className="vacancy"
      data-level={!free ? "empty" : free <= 2 ? "low" : "normal"}
      role="img"
      aria-label={`Свободно ${free} из ${capacity}`}
    >
      <span className="seat-ring">
        <svg viewBox="0 0 46 46" fill="none" strokeWidth="4" aria-hidden>
          <circle cx="23" cy="23" r="20" stroke="var(--line)" />
          {free > 0 && (
            <circle
              cx="23"
              cy="23"
              r="20"
              stroke="currentColor"
              strokeLinecap="round"
              pathLength={total}
              strokeDasharray={`${free} ${total}`}
              transform="rotate(-90 23 23)"
            />
          )}
        </svg>
        {free}
      </span>
      <span>
        {free ? "Свободно" : "Нет мест"}
        <small>из {capacity}</small>
      </span>
    </span>
  );
}

type Props = {
  t: Data;
  count: number;
  status: string;
  reason?: string;
  waitlist?: ReactNode;
};

export function TripCard({ t, count, status, reason, waitlist }: Props) {
  const start = t.stops[t.a];
  const notice = t.error || reason;
  const reviews: Data[] | undefined = t.reviews;
  const rating = reviews?.length
    ? (
        reviews.reduce((sum, r) => sum + r.score, 0) / reviews.length
      ).toLocaleString("ru", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })
    : null;

  return (
    <div className="trip-card-frame">
      <div className="trip-card">
        <div className="itinerary">
          <Times t={t} result />
          <div className="trip-meta">
            <span className="trip-duration">
              <Clock3 size={16} aria-hidden />
              {tripDuration(start, t.stops[t.b])}
            </span>
            <div className="operator-line">
              <h3>
                {t.carrier}{" "}
                <BadgeCheck
                  size={17}
                  color="var(--blue)"
                  aria-label="Перевозчик проверен"
                />
              </h3>
              {reviews && (
                <span className="trip-rating">
                  <Star
                    size={15}
                    aria-hidden
                    fill={rating ? "currentColor" : "none"}
                  />
                  {rating ? (
                    <>
                      {rating}
                      <span>
                        {" "}
                        · {reviews.length}{" "}
                        {plural(reviews.length, ["отзыв", "отзыва", "отзывов"])}
                      </span>
                    </>
                  ) : (
                    "Нет отзывов"
                  )}
                </span>
              )}
            </div>
            {!t.error && (t.delay || status) && (
              <span
                className={
                  t.delay
                    ? "trip-state late"
                    : t.phase === "ready"
                      ? "trip-state ready"
                      : "trip-state"
                }
              >
                {t.delay ? (
                  "Задержка " + t.delay + " мин"
                ) : (
                  <>
                    <CircleCheck size={16} aria-hidden />
                    {status}
                  </>
                )}
              </span>
            )}
            {start.landmark && (
              <span className="pickup">
                <MapPin size={16} aria-hidden />
                {start.landmark}
              </span>
            )}
          </div>
        </div>
        <div className="trip-fare">
          {!t.error && (
            <>
              <div className="fare-label">
                <strong>{rub(t.price * count)}</strong>
                <small>
                  {count === 1 ? "за человека" : count + " × " + rub(t.price)}
                </small>
              </div>
              <Vacancy free={t.free} bus={t.bus} />
            </>
          )}
          {notice || waitlist ? (
            <>
              {notice && <span className="trip-reason">{notice}</span>}
              {!t.error && waitlist}
            </>
          ) : (
            <span className="btn">
              О рейсе <ChevronRight size={17} aria-hidden />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
