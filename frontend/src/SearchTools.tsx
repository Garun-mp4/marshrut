import { useState } from "react";
import { CalendarDays, SlidersHorizontal, X } from "lucide-react";
import { Sheet } from "./TripDetails";
import { Field, Tick, date, today } from "./ui";
import { plural } from "./profileTools";
import type { Data } from "./net";
import "./searchTools.css";

export type TripFilters = {
  time?: string;
  max?: string;
  stop?: string;
  next?: boolean;
};
type Tools = {
  day: string;
  selectDay: (day: string) => void;
  filters: TripFilters;
  apply: (f: TripFilters) => void;
  count: number;
  trips: Data[];
  preview: (f: TripFilters) => number;
};

function CalendarDay({
  day,
  caption,
  selected,
  choose,
}: {
  day: string;
  caption?: string;
  selected?: boolean;
  choose: (day: string) => void;
}) {
  const value = new Date(day + "T00:00:00Z");
  const weekday = value.toLocaleDateString("ru", {
    weekday: "short",
    timeZone: "UTC",
  });
  const month = value
    .toLocaleDateString("ru", { month: "short", timeZone: "UTC" })
    .replace(/\.$/, "");
  return (
    <button
      className="calendar-day"
      aria-pressed={selected}
      aria-label={[
        caption,
        value.toLocaleDateString("ru", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }),
      ]
        .filter(Boolean)
        .join(", ")}
      onClick={() => choose(day)}
    >
      <span>
        {caption ||
          (selected && day.slice(0, 4) !== today().slice(0, 4)
            ? weekday + ", " + value.getUTCFullYear()
            : weekday)}
      </span>
      <strong>{value.getUTCDate()}</strong>
      <small>{month}</small>
    </button>
  );
}

function FilterSheet({
  filters,
  apply,
  count,
  trips,
  preview,
  close,
  day,
}: Tools & { close: () => void }) {
  const [draft, setDraft] = useState(filters);
  const matches = preview(draft);
  const points = [...new Set(trips.map((t) => t.stops[t.a].address))];
  const point = draft.stop;
  return (
    <Sheet
      title="Фильтры"
      close={close}
      footer={
        <>
          <button type="button" className="plain" onClick={() => setDraft({})}>
            Сбросить
          </button>
          <button type="submit" form="search-filters">
            Применить
          </button>
        </>
      }
    >
      <form
        id="search-filters"
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          apply(draft);
          close();
        }}
      >
        <Field
          label="Отправление не раньше"
          type="time"
          value={draft.time}
          on={(time: string) => setDraft({ ...draft, time })}
        />
        <label>
          Цена за место до, ₽
          <input
            type="text"
            inputMode="numeric"
            placeholder="Без ограничения"
            pattern="[0-9]*[1-9][0-9]*"
            title="Введите целое число больше нуля"
            maxLength={9}
            value={draft.max || ""}
            onChange={(e) => setDraft({ ...draft, max: e.target.value.trim() })}
          />
        </label>
        <Field
          label="Место посадки"
          value={point}
          options={[
            ["", "Все остановки"],
            ...points,
            ...(point && !points.includes(point)
              ? [[point, point + " (нет рейсов)"]]
              : []),
          ]}
          on={(stop: string) => setDraft({ ...draft, stop })}
        />
        {count > 1 && (
          <Tick
            value={draft.next}
            on={(next: boolean) => setDraft({ ...draft, next })}
          >
            Только места рядом
          </Tick>
        )}
        <div role="status" className="filter-preview">
          {matches
            ? matches +
              " " +
              plural(matches, ["рейс", "рейса", "рейсов"]) +
              " на " +
              date(day)
            : "Нет подходящих рейсов"}
        </div>
      </form>
    </Sheet>
  );
}

export function SearchTools(props: Tools) {
  const { day, selectDay, filters, apply } = props;
  const [open, setOpen] = useState(false);
  const labels = [
    ["time", filters.time && "С " + filters.time],
    [
      "max",
      filters.max && "До " + Number(filters.max).toLocaleString("ru") + " ₽",
    ],
    ["stop", filters.stop],
    ["next", filters.next && "Места рядом"],
  ] as const;
  const chips = labels.filter(([, text]) => text);
  const first = today(),
    second = today(1);
  const third = day > second ? day : today(2);
  return (
    <>
      <div className="search-tools">
        <div
          role="group"
          aria-label="Быстрый выбор даты"
          className="quick-days"
        >
          {[first, second, third].map((d, i) => (
            <CalendarDay
              key={d}
              day={d}
              selected={day === d}
              choose={selectDay}
              caption={["Сегодня", "Завтра"][i]}
            />
          ))}
        </div>
        <button
          className="open-filters"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={
            "Фильтры" + (chips.length ? ", выбрано " + chips.length : "")
          }
          onClick={(e) => {
            e.currentTarget.focus({ preventScroll: true });
            setOpen(true);
          }}
        >
          <SlidersHorizontal size={19} />
          <span>Фильтры</span>
          {chips.length > 0 && <b>{chips.length}</b>}
        </button>
      </div>
      {chips.length > 0 && (
        <div className="active-filters">
          {chips.map(([key, text]) => (
            <button
              key={key}
              aria-label={"Убрать фильтр «" + text + "»"}
              onClick={() => apply({ ...filters, [key]: undefined })}
            >
              {text}
              <X size={15} />
            </button>
          ))}
        </div>
      )}
      {open && <FilterSheet {...props} close={() => setOpen(false)} />}
    </>
  );
}

export function NoTrips({
  day,
  nearest,
  filtered,
  reset,
  selectDay,
}: {
  day: string;
  nearest: string[];
  filtered: boolean;
  reset: () => void;
  selectDay: (day: string) => void;
}) {
  return (
    <section className="panel no-trips">
      <div className="empty-caption">
        {filtered ? (
          <SlidersHorizontal size={22} />
        ) : (
          <CalendarDays size={23} />
        )}
        <div>
          <h2 className="empty-search" tabIndex={-1}>
            {filtered
              ? "Нет рейсов по этим фильтрам"
              : "На " + date(day) + " рейсов нет"}
          </h2>
          <p>
            {filtered
              ? "Сбросьте фильтры, чтобы увидеть все рейсы на " +
                date(day) +
                "."
              : nearest.length
                ? "Ближайшие даты со свободными местами"
                : "Попробуйте выбрать другую дату или маршрут."}
          </p>
        </div>
      </div>
      {filtered ? (
        <button className="soft" onClick={reset}>
          Сбросить фильтры
        </button>
      ) : (
        nearest.length > 0 && (
          <div
            className="available-days"
            role="group"
            aria-label="Ближайшие даты со свободными местами"
          >
            {nearest.map((d) => (
              <CalendarDay key={d} day={d} choose={selectDay} />
            ))}
          </div>
        )
      )}
    </section>
  );
}
