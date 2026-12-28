import { useState } from "react";
import {
  ArrowLeftRight,
  BusFront,
  Check,
  ChevronRight,
  Copy,
  MapPin,
  Plus,
  X,
  Search,
  CalendarMinus2,
} from "lucide-react";
import { type Data } from "./net";
import {
  type Plan,
  groupFleet,
  routeOf,
  reorder,
  week,
  weekday,
  labelDay,
  shiftDay,
} from "./planning";
import { plural } from "./profileTools";
import { Sheet } from "./Sheet";
import { useDecision } from "./Decision";
import { Field, rub, today } from "./ui";

type Fields = { s: Plan; change: (part: Partial<Plan>) => void };
const description = (v: Data) =>
  "Версия № " +
  v.id +
  " · " +
  v.spec.count +
  " " +
  plural(v.spec.count, ["место", "места", "мест"]) +
  " · " +
  v.spec.quota.length +
  " онлайн";
export function PlanRoute({
  s,
  change,
  d,
  stops,
  rides,
}: Fields & { d: Data; stops: Data[]; rides: Data[] }) {
  const [open, show] = useState<"bus" | "route" | "add" | number>();
  const [search, find] = useState("");
  const [append, setAppend] = useState(false);
  const decide = useDecision();
  const bus = d.vehicles.find((v: Data) => v.id === s.vehicle);
  const routes = new Map<string, Data>();
  for (const t of rides) routes.set(JSON.stringify(routeOf(t)), t);
  const matches = (v: string) =>
    v.toLowerCase().includes(search.trim().toLowerCase());
  const choices =
    open === "bus"
      ? groupFleet(d.vehicles)
          .flat()
          .filter((v) => matches(v.spec.name))
      : open === "route"
        ? [...routes.values()].filter((t) =>
            matches(t.stops.map((p: Data) => p.city).join(" ")),
          )
        : d.stops.filter((v: Data) =>
            matches(v.detail.city + " " + v.detail.address),
          );
  function close() {
    show(undefined);
    find("");
  }
  function update(i: number, part: Data) {
    const next = s.stops.map((stop, j) =>
      i === j ? { ...stop, ...part } : stop,
    );
    const fares = { ...s.fares };
    if (part.id && part.id !== s.stops[i].id) {
      for (const k of Object.keys(fares))
        if (k.split("-").map(Number).includes(i)) delete fares[k];
    }
    change({ stops: next, fares });
  }
  const order = s.stops.map((_, i) => i);
  async function pick(v: Data) {
    const target = open;
    close();
    if (target === "bus") change({ vehicle: v.id });
    else if (target === "route") {
      if (
        await decide({
          title: "Взять маршрут из рейса № " + v.id + "?",
          message:
            "Остановки, время и цены в черновике заменятся. Автобус и даты сохранятся.",
          accept: "Взять маршрут",
        })
      )
        change(routeOf(v));
    } else if (target === "add") {
      const i = order.length - (append ? 0 : 1);
      change(
        reorder(s, [...order.slice(0, i), -1, ...order.slice(i)], {
          id: v.id,
          time: "",
          offset: s.stops[i - 1].offset,
        }),
      );
    } else if (typeof target === "number" && v.id !== s.stops[target].id) {
      if (
        Object.keys(s.fares).some((k) =>
          k.split("-").map(Number).includes(target),
        ) &&
        !(await decide({
          title: "Изменить остановку?",
          message:
            "Для участков с этой остановкой нужно будет заново указать цену.",
          detail: v.detail.city + " · " + v.detail.address,
          accept: "Изменить",
        }))
      )
        return;
      update(target, { id: v.id });
    }
  }
  return (
    <>
      <button
        className="plan-row plan-vehicle"
        aria-haspopup="dialog"
        onClick={() => show("bus")}
      >
        <BusFront />
        <span>
          <small>Автобус</small>
          <b>{bus?.spec.name || "Выберите автобус"}</b>
          {bus && <small>{description(bus)}</small>}
        </span>
        <ChevronRight />
      </button>
      <div className="plan-head">
        <h3>Остановки</h3>
        {routes.size > 0 && (
          <button className="plain" onClick={() => show("route")}>
            <Copy size={16} />
            Из моих рейсов
          </button>
        )}
      </div>
      <div className="plan-stops">
        {s.stops.map((p, i) => (
          <div key={i} className="plan-stop">
            <button
              className="plan-row"
              aria-label={
                "Остановка " +
                (i + 1) +
                " · " +
                stops[i].city +
                " · " +
                stops[i].address
              }
              onClick={() => show(i)}
            >
              <span className="stop-index">{i + 1}</span>
              <span>
                <b>{stops[i].city || "Выберите остановку"}</b>
                <small>{stops[i].address}</small>
              </span>
              <ChevronRight size={18} />
            </button>
            <div className="stop-clock">
              <Field
                label="Местное время"
                type="time"
                value={p.time}
                on={(time: string) => update(i, { time })}
              />
              {i > 0 && (
                <Field
                  label="День поездки"
                  options={[
                    [0, "День выезда"],
                    [1, "+1 день"],
                    [2, "+2 дня"],
                  ]}
                  value={p.offset}
                  on={(offset: string) => update(i, { offset: +offset })}
                />
              )}
              {s.stops.length > 2 && (
                <button
                  className="round"
                  aria-label={"Убрать остановку " + (i + 1)}
                  onClick={async () => {
                    if (
                      await decide({
                        title: "Убрать остановку?",
                        message: "Удалятся только тарифы с этой остановкой.",
                        detail: stops[i].city + " · " + stops[i].address,
                        accept: "Убрать",
                        danger: true,
                      })
                    ) {
                      const next = reorder(
                        s,
                        order.filter((j) => j !== i),
                      );
                      next.stops[0] = { ...next.stops[0], offset: 0 };
                      change(next);
                    }
                  }}
                >
                  <X size={18} />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="plan-controls">
        <button
          className="soft"
          onClick={() => {
            setAppend(false);
            show("add");
          }}
        >
          <Plus size={16} />
          Добавить остановку
        </button>
        {s.stops.length === 2 && (
          <button
            className="plain"
            onClick={() =>
              change({
                stops: s.stops.map((p, i) => ({ ...p, id: s.stops[1 - i].id })),
              })
            }
          >
            <ArrowLeftRight size={16} />
            Поменять направление
          </button>
        )}
      </div>
      {open !== undefined && (
        <Sheet
          title={
            open === "bus"
              ? "Выбор автобуса"
              : open === "route"
                ? "Маршруты"
                : open === "add"
                  ? "Добавить остановку"
                  : "Остановка " + (open + 1)
          }
          close={close}
        >
          {open === "add" && (
            <div
              className="seg"
              role="group"
              aria-label="Куда добавить остановку"
            >
              <button aria-pressed={!append} onClick={() => setAppend(false)}>
                Перед конечной
              </button>
              <button aria-pressed={append} onClick={() => setAppend(true)}>
                В конец
              </button>
            </div>
          )}
          <label className="plan-find">
            <Search size={19} />
            <input
              type="search"
              aria-label="Поиск"
              placeholder={
                open === "bus" ? "Модель или номер" : "Город или адрес"
              }
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </label>
          <div className="plan-list">
            {choices.map((v: Data) => {
              const active =
                open === "bus"
                  ? v.id === s.vehicle
                  : typeof open === "number" && v.id === s.stops[open].id;
              return (
                <button
                  key={v.id}
                  className="plan-row"
                  onClick={() => pick(v)}
                  aria-pressed={!!active}
                >
                  {open === "bus" ? <BusFront /> : <MapPin />}
                  <span>
                    {open === "bus"
                      ? v.spec.name
                      : open === "route"
                        ? v.stops.map((p: Data) => p.city).join(" → ")
                        : v.detail.city}
                    <small>
                      {open === "bus"
                        ? description(v)
                        : open === "route"
                          ? v.stops[0].at.slice(11, 16) +
                            " · от " +
                            rub(
                              Math.min(...(Object.values(v.fares) as number[])),
                            )
                          : v.detail.address}
                    </small>
                  </span>
                  {active && <Check />}
                </button>
              );
            })}
            {!choices.length && <p>Ничего не найдено. Измените запрос.</p>}
          </div>
        </Sheet>
      )}
    </>
  );
}

export function PlanDates({ s, change, days }: Fields & { days: string[] }) {
  const [skip, setSkip] = useState("");
  const repeating = s.days.length > 0;
  const presets = [[], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5, 6]];
  function changeDays(days: number[]) {
    change({
      days: days.sort(),
      to: s.to >= s.from ? s.to : shiftDay(s.from || today(), 6),
    });
  }
  const validSkip =
    skip &&
    skip >= s.from &&
    skip <= s.to &&
    s.days.includes(weekday(skip)) &&
    !s.except.includes(skip);
  return (
    <>
      <div className="seg">
        {["Один раз", "По будням", "Ежедневно"].map((name, i) => (
          <button
            key={name}
            aria-pressed={s.days.join() === presets[i].join()}
            onClick={() => changeDays(presets[i])}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="plan-period">
        <Field
          label="Дата"
          type="date"
          min={s.edit ? undefined : today()}
          value={s.from}
          on={(from: string) =>
            change({
              from,
              ...(from && from > s.to ? { to: shiftDay(from, 6) } : {}),
            })
          }
        />
        {repeating && (
          <Field
            label="До включительно"
            type="date"
            min={s.from}
            value={s.to}
            on={(to: string) => change({ to })}
          />
        )}
      </div>
      <small>Для своего графика выберите дни недели</small>
      <div className="plan-week">
        {week.map((day, i) => (
          <button
            key={i}
            aria-pressed={s.days.includes(i)}
            onClick={() =>
              changeDays(
                s.days.includes(i)
                  ? s.days.filter((x) => x !== i)
                  : [...s.days, i],
              )
            }
          >
            {day}
          </button>
        ))}
      </div>
      {repeating && (
        <>
          <div className="plan-period">
            <Field
              label="Пропустить дату"
              type="date"
              value={skip}
              min={s.from}
              max={s.to}
              on={setSkip}
            />
            <button
              className="soft"
              disabled={!validSkip}
              onClick={() => {
                change({ except: [...s.except, skip].sort() });
                setSkip("");
              }}
            >
              <CalendarMinus2 size={17} />
              Пропустить
            </button>
          </div>
          {skip && !validSkip && (
            <small role="alert">
              Выберите дату выезда в заданном периоде, которая ещё не пропущена.
            </small>
          )}
          {s.except.length > 0 && (
            <div className="actions">
              {s.except.map((date) => (
                <button
                  className="soft"
                  key={date}
                  aria-label={"Вернуть " + date}
                  onClick={() =>
                    change({ except: s.except.filter((x) => x !== date) })
                  }
                >
                  {labelDay(date)} <X size={15} />
                </button>
              ))}
            </div>
          )}
          <div className="plan-dates">
            <b>По графику на ближайшие 30 дней · {days.length}</b>
            <small>{days.map(labelDay).join(", ")}</small>
            <small>Более поздние выезды создаются постепенно.</small>
          </div>
        </>
      )}
    </>
  );
}
