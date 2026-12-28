import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, History, Plus } from "lucide-react";
import { DriverButton, useTripDriver } from "./DriverCard";
import { Sheet } from "./Sheet";
import { stamp } from "./ui";
import type { Data } from "./net";

const events: Record<string, string> = {
  created: "Бронь создана",
  before: "Скоро отправление",
  exitSoon: "Скоро ваша остановка",
  confirmed: "Бронь подтверждена",
  cancel: "Изменение статуса отмены",
  vehicle: "Смена автобуса",
  extend: "Поездка продлена",
  exit: "Оцените поездку",
  offer: "Предложена замена",
  expired: "Срок истёк",
  delay: "Изменение времени",
  assign: "Смена водителя",
  point: "Изменение места посадки",
  replacement: "Замена автобуса",
  arrive: "Прибытие",
  depart: "Выезд",
  ticket: "Билет выдан",
  withdraw: "Рейс отменён",
  "return-ticket": "Возврат одобрен",
};

function title(item: Data) {
  return events[item.kind] || "Обновление поездки";
}

export function TicketDetails({
  order,
  cached,
}: {
  order: Data;
  cached: boolean;
}) {
  const driver = useTripDriver(order.trip);
  const [history, showHistory] = useState(false);
  const items: Data[] = [
    { kind: "created", at: order.created },
    ...order.history,
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const latest = items[0];

  return (
    <section
      className="panel ticket-extras trip-links"
      aria-label="Подробности поездки"
    >
      <DriverButton query={driver} name={order.trip.driver} showBus />
      <button
        className="detail-link"
        aria-haspopup="dialog"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          showHistory(true);
        }}
      >
        <span className="driver-icon">
          <History size={22} />
        </span>
        <span>
          <b>История изменений</b>
          <small>
            {title(latest)} · {stamp(latest.at)}
          </small>
        </span>
        <ChevronRight size={18} />
      </button>
      {order.code && order.owner && !cached && (
        <Link className="detail-link add-leg" to={"/app?linked=" + order.id}>
          <span className="driver-icon">
            <Plus size={23} />
          </span>
          <span>Добавить поездку на другом участке</span>
          <ChevronRight size={18} />
        </Link>
      )}
      {history && (
        <Sheet title="История изменений" close={() => showHistory(false)}>
          <ol className="ticket-timeline">
            {items.map((item, i) => (
              <li key={i}>
                <time dateTime={item.at}>{stamp(item.at)}</time>
                <b>{title(item)}</b>
                {item.text && <p>{item.text}</p>}
              </li>
            ))}
          </ol>
        </Sheet>
      )}
    </section>
  );
}
