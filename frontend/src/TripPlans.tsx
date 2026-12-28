import { Link } from "react-router-dom";
import { CalendarPlus, ArrowLeftRight, RotateCcw } from "lucide-react";
import type { Data } from "./net";
import { orderLeg } from "./currentOrder";
import { calendarEntry, nextSearch } from "./itinerary";

export function TripPlans({ order: o }: { order: Data }) {
  if (!o.code || ["hold", "waiting", "expired"].includes(o.status)) return null;
  const leg = orderLeg(o, Date.now());
  function save() {
    const url = URL.createObjectURL(
      new Blob([calendarEntry(o)], { type: "text/calendar;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "MARSHRUT.ics";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const calendar = leg.active && leg.departure > Date.now();
  const returning =
    leg.active ||
    (o.status === "confirmed" && o.people.some((p: Data) => p.exit));
  return (
    <div className="panel trip-plans">
      {calendar && (
        <button className="plain" onClick={save}>
          <CalendarPlus size={19} />
          Сохранить в календарь
        </button>
      )}
      {returning && (
        <Link to={nextSearch(o, true)}>
          <ArrowLeftRight size={19} />
          Найти обратный рейс
        </Link>
      )}
      {!leg.active && (
        <Link to={nextSearch(o, false)}>
          <RotateCcw size={19} />
          Повторить маршрут
        </Link>
      )}
      {calendar && (
        <small>
          Файл .ics сохранит текущее расписание. Изменения рейса в нём не
          обновятся автоматически.
        </small>
      )}
    </div>
  );
}
