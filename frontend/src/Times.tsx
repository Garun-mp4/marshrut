import { ArrowRight, BusFront } from "lucide-react";
import type { Data } from "./net";
import { time, localDate } from "./design/format";

export function tripDuration(a: Data, b: Data) {
  const minutes = Math.round((Date.parse(b.at) - Date.parse(a.at)) / 60000);
  return [
    minutes >= 60 && Math.floor(minutes / 60) + " ч",
    minutes % 60 > 0 && (minutes % 60) + " мин",
  ]
    .filter(Boolean)
    .join(" ");
}

export function Times({
  t,
  compact = false,
  result = false,
}: {
  t: Data;
  compact?: boolean;
  result?: boolean;
}) {
  const a = t.stops[t.a],
    b = t.stops[t.b];
  const arrival = localDate(b, t.delay);
  return (
    <div className={result ? "times result-times" : "times"}>
      {[a, b].map((stop, i) => (
        <div key={i} className="endpoint">
          {result && (
            <small className="stop-label">
              {i ? "Прибытие" : "Отправление"}
            </small>
          )}
          <strong>{time(stop, t.delay)}</strong>
          <b>{stop.city}</b>
          {i === 1 && arrival !== localDate(a, t.delay) && (
            <small className="arrival-day">{arrival}</small>
          )}
          {!compact && (
            <small>{stop.address.replace(/, (?!.*,)/, ",\u00a0")}</small>
          )}
        </div>
      ))}
      {result ? (
        <span className="direction" aria-hidden>
          <ArrowRight size={18} />
        </span>
      ) : (
        <div className="duration">
          {tripDuration(a, b)}
          <div className="route-line" aria-hidden>
            <BusFront size={16} />
          </div>
        </div>
      )}
    </div>
  );
}
