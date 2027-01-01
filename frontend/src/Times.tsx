import { BusFront } from "lucide-react";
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

export function Times({ t, compact = false }: { t: Data; compact?: boolean }) {
  const a = t.stops[t.a],
    b = t.stops[t.b];
  const arrival = localDate(b, t.delay);
  return (
    <div className="times">
      {[a, b].map((stop, i) => (
        <div key={i} className="endpoint">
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
      <div className="duration">
        {tripDuration(a, b)}
        <div className="route-line" aria-hidden>
          <BusFront size={16} />
        </div>
      </div>
    </div>
  );
}
