import { Armchair, Clock3, Pencil, BriefcaseBusiness } from "lucide-react";
import { Sheet } from "./Sheet";
import { type Data } from "./net";
import { localDate, time, rub } from "./ui";
import { displayBirth } from "./traveller";

export function luggage(s: Data) {
  return (
    [
      s.hand && "Ручная кладь",
      s.bags > 0 && "до 10 кг × " + s.bags,
      s.large > 0 && "до 20 кг × " + s.large,
    ]
      .filter(Boolean)
      .join(" · ") || "Без багажа"
  );
}

export function BookingReview({
  trip,
  people,
  chosen,
  prices,
  seconds,
  total,
  edit,
  close,
  confirm,
  valid,
}: {
  trip: Data;
  people: Data[];
  chosen: Data[];
  prices: number[];
  seconds: number;
  total: number;
  edit: (index?: number) => void;
  close: () => void;
  confirm: () => void;
  valid: boolean;
}) {
  const clock =
    Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  return (
    <Sheet
      title="Всё верно?"
      close={close}
      footer={
        <div className="review-footer">
          <div className="row">
            <span role="timer">
              <Clock3 size={16} /> Осталось {clock}
            </span>
            <strong>{rub(total)}</strong>
          </div>
          <div className="decision-actions">
            <button type="button" className="soft" onClick={() => edit()}>
              К правкам
            </button>
            <button
              type="button"
              className="decision-accept"
              disabled={!seconds || !valid}
              onClick={confirm}
            >
              Перейти к оплате
            </button>
          </div>
        </div>
      }
    >
      <section className="review-route">
        {[trip.a, trip.b].map((index: number) => {
          const stop = trip.stops[index];
          return (
            <div key={index}>
              <b>{time(stop, trip.delay)}</b>
              <div>
                <strong>{stop.city}</strong>
                <small>
                  {localDate(stop, trip.delay)} · {stop.address}
                </small>
              </div>
            </div>
          );
        })}
        <small>{trip.carrier} · Время местное</small>
      </section>
      {people.map((p, i) => (
        <section className="review-person" key={p.seat}>
          <div className="row">
            <b>
              <Armchair size={17} /> Место № {p.seat}
            </b>
            <button
              type="button"
              className="plain"
              aria-label={"Исправить данные для места № " + p.seat}
              onClick={() => edit(i)}
            >
              <Pencil size={15} />
              Исправить
            </button>
          </div>
          {p.token ? (
            <strong>Попутчик по приглашению № {p.token.slice(-4)}</strong>
          ) : (
            <>
              <strong>{p.name}</strong>
              <small>
                {displayBirth(p.birth)} · {p.gender} · {p.country}
              </small>
              <small>
                {p.type} · {p.number}
              </small>
              {p.self && p.save && <small>Данные сохранятся в профиле</small>}
            </>
          )}
          <div className="row review-bags">
            <span>
              <BriefcaseBusiness size={16} />
              {luggage(chosen[i])}
            </span>
            <b>{rub(prices[i])}</b>
          </div>
        </section>
      ))}
      {!valid && (
        <p className="alert" role="alert">
          Данные пассажиров изменились. Вернитесь к форме и проверьте их.
        </p>
      )}
      <small>Билеты появятся после оплаты. Успейте до окончания таймера.</small>
    </Sheet>
  );
}
