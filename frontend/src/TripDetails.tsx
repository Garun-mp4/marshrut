import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Armchair,
  BriefcaseBusiness,
  CalendarDays,
  Clock3,
  BadgeCheck,
  ChevronRight,
  MapPin,
  Minus,
  Plus,
  Star,
  UserRound,
  X,
} from "lucide-react";
import { type Data } from "./net";
import { DriverCard, jpeg, driverScore, formatScore } from "./DriverCard";
import {
  TripName,
  time,
  localDate,
  rub,
  stamp,
  Tick,
  useData,
  Wait,
} from "./ui";
import { yearsLabel } from "./profileTools";
import "./trip.css";

export function Sheet({
  title,
  close,
  children,
  footer,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const outside = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="trip-sheet"
      aria-labelledby="sheet-title"
      onCancel={close}
      onPointerDown={(e) => {
        outside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (outside.current && e.target === e.currentTarget) close();
      }}
    >
      <div className="sheet-layout">
        <header className="row">
          <h2 id="sheet-title">{title}</h2>
          <button className="sheet-close" aria-label="Закрыть" onClick={close}>
            <X size={21} />
          </button>
        </header>
        <div className="sheet-content stack">{children}</div>
        {footer && <footer className="row">{footer}</footer>}
      </div>
    </dialog>
  );
}

export function TripDetails({
  t,
  children,
  carrierReviews,
}: {
  t: Data;
  children: ReactNode;
  carrierReviews: ReactNode;
}) {
  const [sheet, open] = useState<"driver" | "bus" | "carrier">();
  const start = t.stops[t.a],
    bus = t.bus;
  const q = useData(
    "driver-card?trip=" +
      t.id +
      "&driver=" +
      t.driverId +
      "&vehicle=" +
      t.vehicleId,
  );
  const d = q.data;
  const score = d && driverScore(d.reviews);
  const image = d?.vehiclePhoto ? jpeg(d.vehiclePhoto) : "/media/bus480.webp";
  const titles = {
    driver: "Профиль водителя",
    bus: "Автобус",
    carrier: "Перевозчик",
  };
  return (
    <section className="panel trip-info" aria-label="О рейсе">
      {children}
      <a
        className="point trip-point"
        href={
          "https://yandex.ru/maps/?text=" + encodeURIComponent(start.coords)
        }
        target="_blank"
        rel="noreferrer"
        aria-label={
          "Посадка по адресу " +
          start.address +
          ". Открыть на карте в новой вкладке"
        }
      >
        <img alt="" src="/media/stop320.webp" />
        <span>
          <b>Место посадки</b>
          <small>{start.landmark || start.address}</small>
        </span>
        <span className="map-pill">
          <MapPin size={16} /> На карте <ArrowUpRight size={14} />
        </span>
      </a>
      <div
        className="trip-links"
        onClickCapture={(e) => {
          (e.target as Element)
            .closest("button")
            ?.focus({ preventScroll: true });
        }}
      >
        <button
          className="detail-link"
          aria-haspopup="dialog"
          onClick={() => open("driver")}
        >
          <span className="driver-icon">
            {d?.avatar ? (
              <img alt="" src={jpeg(d.avatar)} />
            ) : (
              <UserRound size={25} />
            )}
          </span>
          <span>
            <small>
              Водитель
              {d?.years != null && " · стаж " + yearsLabel(d.years)}
            </small>
            <b>{d?.name || t.driver}</b>
          </span>
          <span className="driver-score">
            <Star size={15} fill={score ? "currentColor" : "none"} />
            {score
              ? formatScore(score)
              : d
                ? "Нет оценок"
                : q.isError
                  ? "Нет данных"
                  : "…"}
          </span>
          <ChevronRight size={18} />
        </button>
        <button
          className="detail-link"
          aria-haspopup="dialog"
          onClick={() => open("bus")}
        >
          <img src={image} alt="" className="bus-icon" />
          <span>
            <small>Автобус</small>
            <b>{bus.name}</b>
          </span>
          <ChevronRight size={18} />
        </button>
        <button
          className="detail-link carrier-link"
          aria-haspopup="dialog"
          onClick={() => open("carrier")}
        >
          <BadgeCheck size={18} />
          <span>{t.carrier}</span>
          <span>О перевозчике</span>
          <ChevronRight size={16} />
        </button>
      </div>
      {sheet && (
        <Sheet title={titles[sheet]} close={() => open(undefined)}>
          {sheet === "driver" ? (
            d ? (
              <DriverCard data={d} />
            ) : (
              <Wait q={q} />
            )
          ) : sheet === "bus" ? (
            <>
              <img
                src={image}
                className="bus-photo"
                alt={d?.vehiclePhoto ? "Автобус рейса" : "Пример автобуса"}
              />
              {!d?.vehiclePhoto && (
                <small>Иллюстрация · фото автобуса не загружено</small>
              )}
              <h3>{bus.name}</h3>
              <p>{bus.features}</p>
              <small>
                {t.carrier} · {d?.name || t.driver}
              </small>
            </>
          ) : (
            <>
              <h3>{t.carrier}</h3>
              {t.demo && (
                <p>
                  <BadgeCheck size={18} /> Проверен в демо
                </p>
              )}
              <small>Обновлено {stamp(t.updated)}</small>
              {carrierReviews}
            </>
          )}
        </Sheet>
      )}
    </section>
  );
}

export function CheckoutTrip({
  trip,
  seats,
  total,
  bags,
  seconds,
}: {
  trip: Data;
  seats: Data[];
  total: number;
  bags: number;
  seconds?: number;
}) {
  const start = trip.stops[trip.a];
  const hand = seats.some((s) => s.hand);
  return (
    <section className="panel checkout-trip" aria-label="Ваша поездка">
      <h2>
        <TripName t={trip} />
      </h2>
      <div className="checkout-when">
        <CalendarDays size={18} />
        {localDate(start, trip.delay)}
        <span>·</span>
        <b>{time(start, trip.delay)}</b>
        {trip.delay > 0 && <small>Задержка {trip.delay} мин</small>}
      </div>
      <a
        className="checkout-stop"
        href={
          "https://yandex.ru/maps/?text=" + encodeURIComponent(start.coords)
        }
        target="_blank"
        rel="noreferrer"
        aria-label={start.address + ". Открыть на карте в новой вкладке"}
      >
        <MapPin size={18} />
        <span>{start.address}</span>
        <ArrowUpRight size={15} />
      </a>
      <div className="checkout-fare">
        <div className="checkout-seats">
          <b>
            <Armchair size={21} />
            {seats.length === 1 ? "Место" : "Места"}
            {" №\u00a0"}
            {seats.map((s) => s.seat).join(", ")}
          </b>
          {(bags > 0 || hand) && (
            <small>
              <BriefcaseBusiness size={15} />
              {[bags > 0 && "Багаж × " + bags, hand && "Ручная кладь"]
                .filter(Boolean)
                .join(" · ")}
            </small>
          )}
        </div>
        <div className="checkout-price">
          <small>При посадке</small>
          <strong>{rub(total)}</strong>
        </div>
      </div>
      {seconds != null && (
        <div className="hold-time" role="timer">
          <Clock3 size={17} />
          {seconds ? (
            <>
              На оформление осталось{" "}
              <b>
                {Math.floor(seconds / 60)}:
                {String(seconds % 60).padStart(2, "0")}
              </b>
            </>
          ) : (
            "Срок удержания истёк"
          )}
        </div>
      )}
    </section>
  );
}

export function Baggage({
  chosen,
  bus,
  price,
  edit,
  fare,
}: {
  chosen: Data[];
  bus: Data;
  price: number;
  edit?: (index: number, patch: Data) => void;
  fare: (s: Data) => number;
}) {
  return (
    <>
      <small>Место {rub(price)} · ручная кладь бесплатно</small>
      {!chosen.length && <p>Выберите место на схеме, чтобы добавить багаж.</p>}
      {(chosen.length ? chosen : [{}]).map((s, i) => (
        <section key={s.seat ?? "rates"} className="bag-seat stack">
          {s.seat && (
            <div className="row">
              <b>Место № {s.seat}</b>
              <b>{rub(fare(s))}</b>
            </div>
          )}
          {["bags", "large"].map((key, j) => {
            const label = j ? "Большой чемодан" : "Чемодан",
              qty = s[key] || 0;
            return (
              <div key={key} className="row bag-row">
                <span>
                  {label}
                  <small>
                    {j ? "До 20 кг · 75 см" : "До 10 кг · 55 см"} ·{" "}
                    <span className="bag-cost">
                      {rub(bus.bagPrice * (j + 1))}
                    </span>
                  </small>
                </span>
                {s.seat &&
                  (edit ? (
                    <div className="bag-counter">
                      <button
                        aria-label={
                          "Убрать " + label.toLowerCase() + " · место " + s.seat
                        }
                        disabled={!qty}
                        onClick={() => edit(i, { [key]: qty - 1 })}
                      >
                        <Minus size={17} />
                      </button>
                      <b aria-live="polite">{qty}</b>
                      <button
                        aria-label={
                          "Добавить " +
                          label.toLowerCase() +
                          " · место " +
                          s.seat
                        }
                        disabled={qty >= 4}
                        onClick={() => edit(i, { [key]: qty + 1 })}
                      >
                        <Plus size={17} />
                      </button>
                    </div>
                  ) : (
                    <b>× {qty}</b>
                  ))}
              </div>
            );
          })}
          {s.seat &&
            (edit ? (
              <Tick value={s.hand} on={(hand: boolean) => edit(i, { hand })}>
                Ручная кладь
              </Tick>
            ) : (
              s.hand && <small>Ручная кладь</small>
            ))}
        </section>
      ))}
    </>
  );
}
