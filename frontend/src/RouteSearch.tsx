import { useState } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
  CalendarDays,
  Check,
  ChevronDown,
  MapPin,
  Minus,
  Plus,
  UsersRound,
} from "lucide-react";
import { Button, Field, Panel, Sheet, today } from "./design";
import { plural } from "./profileTools";
import bus from "./assets/search-bus.svg";
import "./routeSearch.css";

type Props = {
  from: string;
  to: string;
  cities: string[];
  day: string;
  count: number;
  returning: boolean;
  change: (
    patch: Partial<Record<"from" | "to" | "date" | "count", string>>,
  ) => void;
  search: () => void;
  pending: boolean;
};

function CityPicker({
  cities,
  value,
  title,
  pick,
  close,
}: {
  cities: string[];
  value: string;
  title: string;
  pick: (city: string) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const matches = cities.filter((city) =>
    city.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <Sheet title={title} close={close} animate>
      <Field
        type="search"
        label="Поиск города"
        placeholder="Начните вводить название"
        value={query}
        on={setQuery}
      />
      <div className="route-options">
        {matches.map((city) => (
          <Button
            key={city}
            aria-pressed={value === city}
            onClick={() => pick(city)}
          >
            <MapPin size={19} aria-hidden />
            <span>{city}</span>
            {value === city && <Check size={19} aria-hidden />}
          </Button>
        ))}
        {!matches.length && (
          <p role="status">Такого города нет в списке. Проверьте название.</p>
        )}
      </div>
    </Sheet>
  );
}

const shortDate = new Intl.DateTimeFormat("ru", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
function DepartureDates({ day, change }: Pick<Props, "day" | "change">) {
  const [typing, setTyping] = useState(false);
  const dates = [today(), today(1)];
  const custom = !dates.includes(day) && Number.isFinite(Date.parse(day));
  return (
    <div className="quick-days" role="group" aria-label="Быстрый выбор даты">
      {dates.map((d, i) => (
        <Button
          key={d}
          aria-pressed={day === d}
          onClick={() => change({ date: d })}
        >
          <span>{i === 0 ? "Сегодня" : "Завтра"}</span>
          <small>{shortDate.format(new Date(d))}</small>
        </Button>
      ))}
      <label className="route-date" data-selected={custom}>
        <span aria-hidden="true">
          {custom ? (
            <>
              {shortDate.format(new Date(day))}
              <small>{day.slice(0, 4)}</small>
            </>
          ) : (
            <>
              <CalendarDays size={18} />
              Другая дата
            </>
          )}
        </span>
        <input
          type="date"
          aria-label="Дата отправления"
          min={today(-1)}
          value={day}
          data-typing={typing}
          onBlur={() => setTyping(false)}
          onPointerDown={() => setTyping(false)}
          onKeyDown={(e) => {
            if (
              (e.key === "Enter" || e.key === " ") &&
              e.currentTarget.showPicker
            ) {
              e.preventDefault();
              e.currentTarget.showPicker();
            } else if (/^(Arrow|[0-9]|Backspace|Delete)/.test(e.key)) {
              setTyping(true);
            }
          }}
          onClick={(e) => e.currentTarget.showPicker?.()}
          onChange={(e) => {
            if (e.target.value && e.target.validity.valid)
              change({ date: e.target.value });
          }}
        />
      </label>
    </div>
  );
}

function Passengers({ count, change }: Pick<Props, "count" | "change">) {
  return (
    <div className="route-count">
      <UsersRound size={20} aria-hidden />
      <span>Пассажиры</span>
      <Button
        aria-label="Убрать пассажира"
        disabled={count <= 1}
        onClick={() => change({ count: String(count - 1) })}
      >
        <Minus size={18} />
      </Button>
      <label>
        <strong aria-hidden="true">
          {count}
          <span> {plural(count, ["человек", "человека", "человек"])}</span>
        </strong>
        <select
          aria-label="Пассажиры"
          value={count}
          onChange={(e) => change({ count: e.target.value })}
        >
          {Array.from({ length: 8 }, (_, i) => (
            <option key={i + 1}>{i + 1}</option>
          ))}
        </select>
      </label>
      <Button
        aria-label="Добавить пассажира"
        disabled={count >= 8}
        onClick={() => change({ count: String(count + 1) })}
      >
        <Plus size={18} />
      </Button>
    </div>
  );
}

export function RouteSearch({
  from,
  to,
  cities,
  day,
  count,
  returning,
  change,
  search,
  pending,
}: Props) {
  const [open, setOpen] = useState<"from" | "to">();
  const close = () => setOpen(undefined);
  const city = (key: "from" | "to") => (
    <Button
      className="route-city"
      aria-haspopup="dialog"
      aria-expanded={open === key}
      onClick={(e) => {
        e.currentTarget.focus({ preventScroll: true });
        setOpen(key);
      }}
    >
      <small>{key === "from" ? "Откуда" : "Куда"}</small>
      <strong>{key === "from" ? from : to}</strong>
      <ChevronDown size={18} aria-hidden />
    </Button>
  );
  return (
    <>
      <Panel className="route-search" aria-labelledby="route-title">
        <div className="route-intro">
          <h1 id="route-title">
            {returning ? "Обратный рейс" : "Куда поедем?"}
          </h1>
          <img src={bus} alt="" width="360" height="112" />
        </div>
        <div className="route-cities">
          {city("from")}
          <Button
            className="route-swap"
            aria-label="Обменять города"
            onClick={() => change({ from: to, to: from })}
          >
            <ArrowRightLeft size={20} />
          </Button>
          {city("to")}
        </div>
        <DepartureDates day={day} change={change} />
        <Passengers count={count} change={change} />
        <Button className="route-submit" pending={pending} onClick={search}>
          {pending ? "Ищем рейсы…" : "Найти рейсы"}{" "}
          <ArrowRight size={19} aria-hidden />
        </Button>
      </Panel>
      {open && (
        <CityPicker
          cities={cities}
          value={open === "from" ? from : to}
          title={open === "from" ? "Откуда едем?" : "Куда едем?"}
          close={close}
          pick={(v) => {
            close();
            change(
              open === "from"
                ? { from: v, to: v === to ? from : to }
                : { to: v, from: v === from ? to : from },
            );
          }}
        />
      )}
    </>
  );
}
