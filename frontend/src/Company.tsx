import { OwnerSubscription, BillActions, invoiceState } from "./Subscription";
import { useParams, useSearchParams } from "react-router-dom";
import {
  Ticket as TicketIcon,
  BusFront,
  CalendarDays,
  ChartNoAxesCombined,
  Clock3,
  MessagesSquare,
  Send,
  Star,
  UsersRound,
  Wallet,
  History,
  Route,
  UserPlus,
  Copy,
  ChevronDown,
  type LucideIcon,
} from "lucide-react";
import { Reviews, Cases, Delivery, Journal } from "./Admin";
import { Summary, SearchList } from "./design/Lists";
import { Tag } from "./design/controls";
import { Empty } from "./Entry";
import { Sheet } from "./Sheet";
import "./company.css";
import { eventName as statusName } from "./adminEvents";
import { EditSheet } from "./EditSheet";
import { Shifts } from "./Shifts";
import { useDecision } from "./Decision";
import { useContext, useState } from "react";
import { Garage } from "./Garage";
import { type Data } from "./net";
import {
  useData,
  useAction,
  Wait,
  Field,
  Title,
  Tick,
  Session,
  TripName,
  stamp,
  today,
  time,
  rub,
  phase,
} from "./ui";
import { Manifest, CommandButton } from "./Driver";

const sections: Record<string, [string, LucideIcon]> = {
  Рейсы: ["trips", Route],
  Смены: ["shifts", Clock3],
  Расписание: ["schedule", CalendarDays],
  Автопарк: ["fleet", BusFront],
  Сотрудники: ["team", UsersRound],
  Подписка: ["billing", Wallet],
  Показатели: ["stats", ChartNoAxesCombined],
  Отзывы: ["reviews", Star],
  Обращения: ["cases", MessagesSquare],
  Доставка: ["delivery", Send],
  Журнал: ["log", History],
};
export function Company() {
  const { id } = useParams(),
    [params, setParams] = useSearchParams(),
    [limit, more] = useState(80),
    q = useData(
      "company?id=" + id + (limit > 80 ? "&limit=" + limit : ""),
      5000,
      false,
    ),
    [menu, open] = useState(false),
    [trip, I] = useState(0),
    [day, D] = useState(today());
  const roles = useContext(Session).roles || [],
    owner = roles.some(
      (r: Data) => r.carrier_id === +id! && r.role === "owner",
    );
  if (!q.data) return <Wait q={q} />;
  const d = q.data,
    c = Number(id),
    editor = !d.config;
  const tabs = editor
    ? ["Расписание", "Автопарк"]
    : [
        "Рейсы",
        "Смены",
        "Расписание",
        "Автопарк",
        ...(owner
          ? [
              "Сотрудники",
              "Подписка",
              ...(!d.features || d.features.includes("stats")
                ? ["Показатели"]
                : []),
            ]
          : []),
        "Отзывы",
        "Обращения",
        "Доставка",
        "Журнал",
      ];
  const name =
      tabs.find((label) => sections[label][0] === params.get("tab")) || tabs[0],
    title = roles.find((r: Data) => r.carrier_id === c)?.carrier__name,
    total =
      name === "Журнал"
        ? d.eventCount
        : name === "Доставка"
          ? Math.max(d.jobCount, d.receiptCount)
          : name === "Обращения"
            ? d.caseCount
            : 0,
    items = d.trips?.filter((t: Data) => t.day === day) || [],
    t = items.find((x: Data) => x.id === trip) || items[0];
  function go(x: string) {
    open(false);
    if (name !== x) {
      setParams({ tab: sections[x][0] });
      window.scrollTo(0, 0);
    }
  }
  const nav = (
    <nav aria-label="Разделы компании" className="tabs co-tabs">
      {tabs.map((x) => {
        const Icon = sections[x][1];
        return (
          <button key={x} aria-pressed={x === name} onClick={() => go(x)}>
            <Icon size={20} aria-hidden />
            {x}
          </button>
        );
      })}
    </nav>
  );
  const missing = !drivers(d).length
    ? "Сначала добавьте водителя"
    : !d.vehicles.length
      ? "Сначала добавьте автобус"
      : d.stops.length < 2
        ? "Недостаточно остановок"
        : "";
  return (
    <div className={"company" + (editor ? " co-editor" : "")}>
      <div className="co-head">
        <Title small={title}>
          {owner
            ? "Управление"
            : editor
              ? "Парк и расписание"
              : "Диспетчерская"}
        </Title>
        <button
          className="co-switch"
          onClick={() => open(true)}
          aria-expanded={menu}
        >
          Разделы <ChevronDown size={16} />
        </button>
      </div>
      {nav}
      {menu && (
        <Sheet title="Разделы компании" close={() => open(false)}>
          {nav}
        </Sheet>
      )}
      <div className="co-section-title" role="heading" aria-level={2}>
        {name}
      </div>
      {d.state === "suspended" && (
        <p className="alert">
          Работа компании приостановлена. Продажи недоступны.
        </p>
      )}
      {name === "Рейсы" ? (
        <div className="workspace">
          <aside className="stack">
            <Field type="date" label="Календарь" value={day} on={D} />
            {items.map((x: Data) => (
              <button
                key={x.id}
                aria-pressed={t.id === x.id}
                className={"triptab " + (t.id === x.id ? "dark" : "white")}
                onClick={() => I(x.id)}
              >
                <b>
                  {time(x.stops[0], x.delay)} · № {x.id}
                </b>
                <TripName t={x} />
                <small>
                  {x.driver} · {phase[x.phase]}
                </small>
              </button>
            ))}
          </aside>
          {!t && (
            <div className="co-no-trips">
              <Empty icon={CalendarDays} title="Нет выездов на эту дату">
                <p>Выберите другую дату или откройте расписание компании.</p>
                <button className="soft" onClick={() => go("Расписание")}>
                  Открыть расписание
                </button>
              </Empty>
            </div>
          )}
          {t && (
            <>
              <Manifest key={t.id} dispatch id={t.id} />
              <Control key={"c" + t.id} t={t} d={d} />
            </>
          )}
        </div>
      ) : (
        <div className="stack medium">
          {name === "Смены" ? (
            <Shifts company={c} />
          ) : name === "Автопарк" ? (
            <Garage d={d} c={c} />
          ) : name === "Расписание" ? (
            missing ? (
              <Empty icon={CalendarDays} title={missing}>
                {!drivers(d).length ? (
                  owner ? (
                    <button className="soft" onClick={() => go("Сотрудники")}>
                      К сотрудникам
                    </button>
                  ) : (
                    <p>Попросите владельца пригласить водителя.</p>
                  )
                ) : !d.vehicles.length ? (
                  <button className="soft" onClick={() => go("Автопарк")}>
                    К автопарку
                  </button>
                ) : (
                  <p>Попросите администратора добавить точки в справочник.</p>
                )}
              </Empty>
            ) : (
              <Schedule d={d} c={c} />
            )
          ) : (
            <div className="co-records ad-content" key={name}>
              <h2 className="co-title">{name}</h2>
              <Manage
                name={name}
                d={{ ...d, names: new Map([[c, title]]) }}
                c={c}
                owner={owner}
              />
              {total > limit && (
                <div className="ad-more">
                  <small>
                    Поиск по загруженным записям · {limit} из {total}
                  </small>
                  {limit < 1000 && (
                    <button
                      className="soft"
                      disabled={q.isFetching}
                      onClick={() => more(Math.min(limit * 2, 1000))}
                    >
                      Загрузить ещё
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
function Control({ t, d }: any) {
  const q = useData("trips/" + t.id + "/manifest"),
    a = useAction(),
    [driver, D] = useState(t.driverId),
    [vehicle, V] = useState(t.vehicleId),
    [delay, L] = useState(t.delay);
  const [edit, show] = useState<"quota" | "extra" | "point">();
  const m = q.data;
  if (!m) return <Wait q={q} />;
  const x = m.state,
    r = x.replacement;
  function run(op: string, data: Data = {}) {
    a.run("trips/" + t.id + "/" + op, { ...data, trip: t.id, rev: m!.rev });
  }
  const stop = t.stops[x.index];
  return (
    <div className="stack controls">
      <div className="panel stack">
        <h3>Управление рейсом</h3>
        {m.demand?.length > 0 && (
          <div className="stack">
            <b>Лист ожидания</b>
            {m.demand.map((r: Data) => (
              <div key={r.a + "-" + r.b}>
                {m.stops[r.a].address} → {m.stops[r.b].address}
                <small>
                  Заявок · {r.requests} · Предложений · {r.offers}
                </small>
              </div>
            ))}
          </div>
        )}
        {a.feedback}
        <Field
          label="Задержка, мин"
          type="number"
          min={0}
          value={delay}
          on={L}
        />
        <button onClick={() => run("delay", { minutes: delay })}>
          Сообщить пассажирам
        </button>
        <Field
          label="Водитель"
          value={driver}
          options={drivers(d)}
          on={(v: string) => D(+v)}
        />
        <button className="soft" onClick={() => run("assign", { driver })}>
          Передать смену
        </button>
        <Field
          label="Замена автобуса"
          value={vehicle}
          options={d.vehicles.map((v: Data) => [
            v.id,
            v.spec.name + " · v" + v.id,
          ])}
          on={V}
        />
        <button
          className="soft"
          onClick={() =>
            run("replacement", {
              vehicle: Number(vehicle),
            })
          }
        >
          Проверить перенос
        </button>
        {r && (
          <>
            <b>
              {r.name} ·{" "}
              {r.short ? "Не хватает кресел или багажника" : "Проверка мест"}
            </b>
            {r.offers.map((o: Data) => (
              <div key={o.id}>
                № {o.old} → {o.new || "—"} ·{" "}
                {o.decision === "yes"
                  ? "Согласовано"
                  : o.decision === "no"
                    ? "Отказ"
                    : "Ждём ответа"}
                {o.manual && o.decision === "pending" && o.new && (
                  <div className="row">
                    {[true, false].map((accept) => (
                      <button
                        key={String(accept)}
                        disabled={a.busy}
                        className="plain"
                        onClick={() =>
                          run("manual-decision", { seatId: o.id, accept })
                        }
                      >
                        {accept ? "Записать согласие" : "Записать отказ"}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <button
              disabled={
                r.short || r.offers.some((o: Data) => o.decision !== "yes")
              }
              onClick={() => run("replacement", { apply: true })}
            >
              Перенести
            </button>
            <button
              className="plain"
              onClick={() => run("replacement", { abort: true })}
            >
              Отменить проект
            </button>
          </>
        )}
        {x.freeze && !r && (
          <button onClick={() => run("resume")}>
            Сверили · открыть продажи
          </button>
        )}
      </div>
      <div className="panel stack">
        <h3>Ограничения</h3>
        {["pause", "offlineSales", "integrationPause"].map((k, i) => (
          <Tick
            key={k}
            value={x[k]}
            on={(v: boolean) => run("flags", { [k]: v })}
          >
            {["Пауза продаж", "Закрыть в пути", "Пауза интеграций"][i]}
          </Tick>
        ))}
        <button className="plain" onClick={() => show("quota")}>
          Квота мест и багажа
        </button>
        <button className="plain" onClick={() => show("extra")}>
          Учесть груз
        </button>
        <button className="plain" onClick={() => show("point")}>
          Изменить точку
        </button>
        {edit && (
          <EditSheet
            key={edit}
            close={() => show(undefined)}
            path={"trips/" + t.id + "/" + edit}
            title={
              {
                quota: "Квота мест и багажа",
                extra: "Дополнительный груз",
                point: "Изменить остановку",
              }[edit]
            }
            fields={
              edit === "quota"
                ? [
                    {
                      key: "quota",
                      label: "Места для продажи через запятую",
                      value: t.bus.quota.join(", "),
                      pattern: "[0-9]+( *, *[0-9]+)*",
                    },
                    {
                      key: "units",
                      label: "Объём, ед.",
                      value: x.limits?.units ?? t.bus.units,
                      max: t.bus.units,
                    },
                    {
                      key: "mass",
                      label: "Масса, г",
                      value: x.limits?.mass ?? t.bus.mass,
                      max: t.bus.mass,
                    },
                  ]
                : edit === "extra"
                  ? [
                      {
                        key: "units",
                        label: "Груз на весь путь, ед. по 10 кг",
                        min: 1,
                        max: t.bus.units,
                      },
                    ]
                  : [
                      { key: "address", label: "Адрес", value: stop.address },
                      {
                        key: "coords",
                        label: "Координаты",
                        value: stop.coords,
                      },
                      {
                        key: "landmark",
                        label: "Ориентир",
                        value: stop.landmark,
                        optional: true,
                      },
                    ]
            }
            payload={(v) => ({
              trip: t.id,
              rev: m.rev,
              ...(edit === "quota"
                ? {
                    quota: [...new Set(v.quota.split(",").map(Number))],
                    units: +v.units,
                    mass: +v.mass,
                  }
                : edit === "extra"
                  ? {
                      a: 0,
                      b: t.stops.length - 1,
                      units: +v.units,
                      mass: +v.units * 10000,
                    }
                  : { index: x.index, ...v }),
            })}
          />
        )}
        <button className="plain" onClick={() => run("withdraw")}>
          Снять пустой рейс
        </button>
        {m.state.phase === "ready" && m.people.length > 0 && (
          <button
            className="plain"
            onClick={() =>
              run("withdraw", {
                cancelBookings: true,
                summary:
                  t.day +
                  " · мест " +
                  m.people.length +
                  " · оплачено онлайн " +
                  rub(
                    m.people
                      .filter((p: Data) => p.online)
                      .reduce((sum: number, p: Data) => sum + p.fare, 0),
                  ),
              })
            }
          >
            Отменить рейс с бронями
          </button>
        )}
      </div>
    </div>
  );
}
const drivers = (d: Data) =>
  d.members
    .filter((m: Data) => m.role === "driver")
    .map((m: Data) => [m.user_id, m.user__name]);
function Schedule({ d, c }: any) {
  const decide = useDecision();
  const a = useAction(),
    [s, S] = useState<Data>({
      from: today(1),
      to: today(7),
      days: [],
      driver: drivers(d)[0]?.[0],
      vehicle: d.vehicles.at(-1)?.id,
      stops: [
        { id: d.stops[0].id, time: "09:30", offset: 0 },
        { id: d.stops[1].id, time: "13:20", offset: 0 },
      ],
      fares: { "0-1": 145000 },
    });
  const change = (x: Data) => S({ ...s, ...x });
  function stop(i: number, x: Data) {
    change({
      stops: s.stops.map((p: Data, j: number) =>
        i === j ? { ...p, ...x } : p,
      ),
    });
  }
  return (
    <>
      <div className="panel stack co-schedule">
        <h2>{s.edit ? "Изменить будущие выпуски" : "Новый выезд"}</h2>
        <div className="duo">
          <Field
            label="Водитель"
            value={s.driver}
            options={drivers(d)}
            on={(v: string) => change({ driver: +v })}
          />
          <Field
            label="Автобус"
            value={s.vehicle}
            options={d.vehicles.map((v: Data) => [
              v.id,
              v.spec.name + " · v" + v.id,
            ])}
            on={(v: string) => change({ vehicle: +v })}
          />
        </div>
        {s.stops.map((p: Data, i: number) => (
          <div key={i} className="formgrid inset">
            {i >= 2 && (
              <button
                className="plain"
                onClick={async () =>
                  (await decide({
                    title: "Убрать остановку?",
                    message: "Дополнительные тарифы будут сброшены.",
                    accept: "Убрать",
                    danger: true,
                  })) &&
                  change({
                    stops: s.stops.filter((_: any, j: number) => i !== j),
                    fares: { "0-1": s.fares["0-1"] || 0 },
                  })
                }
              >
                Убрать остановку и сбросить дополнительные тарифы
              </button>
            )}
            <div className="co-stop">
              <Field
                label={"Остановка " + (i + 1)}
                value={p.id}
                options={d.stops.map((x: Data) => [
                  x.id,
                  x.detail.city + " · " + x.detail.address,
                ])}
                on={(v: string) => stop(i, { id: +v })}
              />
              <small>
                {d.stops.find((x: Data) => x.id === p.id)?.detail.address}
              </small>
            </div>
            <Field
              type="time"
              label="Местное время"
              value={p.time}
              on={(time: string) => stop(i, { time })}
            />
            <Field
              label="День поездки"
              options={[
                [0, "В день выезда"],
                [1, "На следующий день"],
                [2, "Через два дня"],
              ]}
              value={p.offset}
              on={(offset: string) => stop(i, { offset: +offset })}
            />
          </div>
        ))}
        <button
          className="soft"
          onClick={() =>
            change({
              stops: [
                ...s.stops,
                { id: d.stops[0].id, time: "19:00", offset: 0 },
              ],
            })
          }
        >
          Добавить остановку
        </button>
        <div className="duo">
          {s.stops.flatMap((_: any, i: number) =>
            s.stops.map((__: any, j: number) => {
              const k = i + "-" + j;
              return (
                j > i && (
                  <Field
                    key={k}
                    label={
                      "Тариф " +
                      (i + 1) +
                      " → " +
                      (j + 1) +
                      " · " +
                      [i, j]
                        .map(
                          (n) =>
                            d.stops.find((x: Data) => x.id === s.stops[n].id)
                              ?.detail.city,
                        )
                        .join(" → ") +
                      ", ₽"
                    }
                    value={(s.fares[k] || 0) / 100}
                    type="number"
                    on={(v: number) => {
                      const fares = { ...s.fares };
                      if (v) fares[k] = Math.round(v * 100);
                      else delete fares[k];
                      change({ fares });
                    }}
                  />
                )
              );
            }),
          )}
        </div>
        <small>
          Нулевой тариф закрывает участок. Для обратного рейса создайте
          отдельный выезд.
        </small>
        <Field
          label="Дата"
          min={s.edit ? undefined : today()}
          value={s.from}
          type="date"
          on={(from: string) => change({ from })}
        />
        {d.features && !d.features.includes("schedule") ? (
          <small>Регулярные рейсы недоступны на текущем тарифе.</small>
        ) : (
          <>
            <h3>Повторять по дням</h3>
            <small>
              {s.days.length
                ? "Выберите дни выезда. Выходные можно пропустить."
                : "Без повторений · один выезд"}
            </small>
            <div className="actions">
              {["По будням", "Ежедневно", "Один раз"].map((x, i) => (
                <button
                  key={x}
                  className="soft"
                  onClick={() =>
                    change({
                      days:
                        i === 2
                          ? []
                          : Array.from({ length: i ? 7 : 5 }, (_, k) => k),
                    })
                  }
                >
                  {x}
                </button>
              ))}
            </div>
            <div className="actions">
              {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((k, i) => (
                <button
                  key={k}
                  aria-pressed={s.days.includes(i)}
                  className={s.days.includes(i) ? "dark" : "soft"}
                  onClick={() =>
                    change({
                      days: s.days.includes(i)
                        ? s.days.filter((n: number) => n !== i)
                        : [...s.days, i],
                    })
                  }
                >
                  {k}
                </button>
              ))}
            </div>
            {!!s.days.length && (
              <>
                <Field
                  label="До"
                  value={s.to}
                  type="date"
                  on={(to: string) => change({ to })}
                />
                <Field
                  label="Пропустить дату"
                  type="date"
                  min={s.from}
                  max={s.to}
                  value=""
                  on={(v: string) =>
                    v &&
                    change({ except: [...new Set([...(s.except || []), v])] })
                  }
                />
                <div className="actions">
                  {s.except?.map((day: string) => (
                    <button
                      className="soft"
                      key={day}
                      onClick={() =>
                        change({
                          except: s.except.filter((v: string) => v !== day),
                        })
                      }
                    >
                      {day} ×
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {d.canPublish === false && (
          <small>Для публикации активируйте подписку.</small>
        )}
        <button
          disabled={
            d.canPublish === false ||
            (s.days.length > 0 &&
              d.features &&
              !d.features.includes("schedule")) ||
            a.busy ||
            !s.driver ||
            !s.vehicle ||
            !s.from ||
            (!!s.days.length && (!s.to || s.to < s.from))
          }
          onClick={() => {
            const { edit, revision, ...spec } = s;
            a.run(
              s.edit ? "company/revise" : "company/publish",
              {
                carrier: c,
                spec,
                id: edit,
                revision,
              },
              edit
                ? (result) => change({ revision: result.revision })
                : undefined,
              s.edit ? "Шаблон обновлён" : "Сохранено в учебном расписании",
            );
          }}
        >
          {s.edit ? "Обновить шаблон" : "Опубликовать в демо"}
        </button>
        {s.edit && (
          <button
            className="plain"
            onClick={() => change({ edit: null, revision: undefined })}
          >
            Сделать копию
          </button>
        )}
        {a.feedback}
      </div>
      {d.patterns.map((p: Data) => (
        <div className="panel row" key={p.id}>
          {p.spec.from} — {p.spec.to}
          {d.features && !d.features.includes("schedule") ? (
            <small>На паузе</small>
          ) : (
            <>
              <button
                className="plain"
                onClick={() => {
                  S({ ...p.spec, edit: p.id, revision: p.revision });
                  window.scrollTo(0, 0);
                }}
              >
                Изменить
              </button>
              <CommandButton
                path="company/pause"
                body={{
                  carrier: c,
                  id: p.id,
                  paused: !p.paused,
                  revision: p.revision,
                }}
              >
                {p.paused ? "Возобновить" : "Пауза"}
              </CommandButton>
            </>
          )}
        </div>
      ))}
    </>
  );
}
type CompanyProps = { d: Data; c: number; owner: boolean };
function Manage({ name, d, c, owner }: CompanyProps & { name: string }) {
  const a = useAction();
  if (name === "Отзывы") return <Reviews d={d} carrier={c} />;
  if (name === "Обращения") return <Cases d={d} carrier={c} />;
  if (name === "Журнал") return <Journal d={d} />;
  if (name === "Доставка")
    return (
      <>
        {owner && (
          <details className="co-box">
            <summary>Настроить симулятор доставки</summary>
            <div className="duo">
              {["sms", "ticket"].map((k, i) => (
                <Field
                  key={k}
                  label={i ? "Билетная система" : "СМС"}
                  value={d.config[k] || "ok"}
                  options={[
                    ["ok", "Приём"],
                    ["lost", "Потеря ответа"],
                    ["reject", "Отказ"],
                    ["delay", "Задержка"],
                    ["duplicate", "Повтор квитанции"],
                  ]}
                  disabled={a.busy}
                  on={(v: string) =>
                    a.run("company/settings", { carrier: c, [k]: v })
                  }
                />
              ))}
            </div>
            {a.feedback}
          </details>
        )}
        <Delivery d={d} carrier={c} />
      </>
    );
  if (name === "Сотрудники") return <Team d={d} c={c} />;
  if (name === "Подписка") return <Subscription d={d} c={c} />;
  return (
    <>
      <h3>Учебные поездки</h3>
      <Summary
        items={[
          ["Брони", d.orders, TicketIcon, "blue"],
          ["Через сайт", d.web, UsersRound, "green"],
          ["Неявки", d.missed, Clock3, "amber"],
        ]}
      />
      <div className="ad-plan">
        <div>
          <small>Расход на СМС по модели</small>
          <b>
            {rub(d.smsUsed * 1200)} <span>за {d.smsUsed} СМС</span>
          </b>
          <p>{rub(Math.round((d.smsUsed * 1200) / d.slots))} на слот</p>
        </div>
      </div>
      <h3>Реальные поездки</h3>
      <Summary
        items={[
          ["Посадки", d.stats.boarded, BusFront, "blue"],
          [
            "На своём месте",
            d.stats.same + " из " + d.stats.answers,
            UsersRound,
            "green",
          ],
          ["Отказы", d.stats.denied, MessagesSquare, "amber"],
        ]}
      />
      <small>
        Поездки на своём месте учитываются по ответам пассажиров. В число
        отказов входят только подтверждённые случаи.
      </small>
    </>
  );
}

function Team({ d, c }: Pick<CompanyProps, "d" | "c">) {
  const [show, open] = useState(false);
  const user = useContext(Session);
  return (
    <>
      <SearchList
        items={d.members}
        placeholder="Имя или роль"
        empty="Сотрудников пока нет"
        search={(x) => [x.user__name, statusName(x.role)]}
        filter={(x) => x.role}
        options={{
          "": "Все роли",
          driver: "Водители",
          dispatch: "Диспетчеры",
          owner: "Владельцы",
        }}
        extra={
          <button onClick={() => open(true)}>
            <UserPlus size={18} />
            Пригласить
          </button>
        }
        render={(x) => <Staff x={x} c={c} me={user.id === x.user_id} />}
      />
      {show && (
        <InviteStaff features={d.features} c={c} close={() => open(false)} />
      )}
    </>
  );
}
function Staff({ x, c, me }: { x: Data; c: number; me: boolean }) {
  const a = useAction({ label: x.user__name + " · " + statusName(x.role) });
  return (
    <div className="ad-record">
      <div className="ad-meta">
        <b>
          {x.user__name || "Сотрудник № " + x.user_id}
          {me && " · Вы"}
        </b>
        <Tag state={x.role === "owner" ? "purple" : "blue"}>
          {statusName(x.role)}
        </Tag>
      </div>
      {(!me || x.role === "driver") && (
        <div className="ad-meta">
          {x.role === "driver" && (
            <Tick
              value={x.editor}
              on={(editor: boolean) =>
                a.run("company/editor", { carrier: c, id: x.id, editor })
              }
            >
              Парк и расписание
            </Tick>
          )}
          {!me && (
            <button
              className="ad-danger"
              disabled={a.busy}
              onClick={() => a.run("company/revoke", { carrier: c, id: x.id })}
            >
              Отозвать доступ
            </button>
          )}
        </div>
      )}
      {a.feedback}
    </div>
  );
}
function InviteStaff({
  c,
  close,
  features,
}: {
  c: number;
  features?: string[];
  close: () => void;
}) {
  const [role, setRole] = useState("driver"),
    [email, setEmail] = useState(""),
    [editor, allow] = useState(false),
    [link, show] = useState(""),
    [note, say] = useState("");
  const a = useAction();
  return (
    <Sheet
      title={link ? "Приглашение готово" : "Пригласить сотрудника"}
      close={close}
    >
      {link ? (
        <>
          <p>
            Передайте ссылку сотруднику с почтой {email}. Она действует сутки.
          </p>
          <label>
            Ссылка на приглашение
            <input value={link} readOnly onFocus={(e) => e.target.select()} />
          </label>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                say("Ссылка скопирована");
              } catch {
                say("Выделите ссылку и скопируйте вручную");
              }
            }}
          >
            <Copy size={17} />
            Скопировать ссылку
          </button>
          <small role="status">{note}</small>
        </>
      ) : (
        <>
          <Field
            label="Почта сотрудника"
            type="email"
            value={email}
            on={setEmail}
          />
          <Field
            label="Роль"
            options={[
              ["driver", "Водитель"],
              ["dispatch", "Диспетчер"],
              ["owner", "Владелец"],
            ].filter(
              ([key]) =>
                key === "driver" || !features || features.includes(key),
            )}
            value={role}
            on={setRole}
          />
          {role === "driver" ? (
            <Tick value={editor} on={allow}>
              Разрешить менять парк и расписание
            </Tick>
          ) : (
            <small>
              {role === "owner"
                ? "Владелец может управлять сотрудниками и подпиской."
                : "Диспетчер управляет рейсами и сменами."}
            </small>
          )}
          {a.feedback}
          <button
            disabled={a.busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)}
            onClick={() =>
              a.run(
                "invite",
                {
                  carrier: c,
                  email,
                  role,
                  editor: role === "driver" && editor,
                },
                (r) => show(location.origin + "/app/invite#" + r.token),
                "",
              )
            }
          >
            Создать ссылку на сутки
          </button>
        </>
      )}
    </Sheet>
  );
}
function Subscription({ d, c }: Pick<CompanyProps, "d" | "c">) {
  const settings = useAction();
  const [contact, changeContact] = useState(d.config.contact || "");
  const [payments, changePayments] = useState(d.config.payments || "");
  return (
    <>
      {d.subscription && <OwnerSubscription d={d} key={c} />}
      <details className="co-box">
        <summary>Контакты и способы оплаты</summary>
        <div className="stack">
          <Field
            label="Контакт диспетчера"
            value={contact}
            on={changeContact}
          />
          <Field label="Способы оплаты" value={payments} on={changePayments} />
          <button
            className="soft"
            disabled={settings.busy}
            onClick={() =>
              settings.run("company/settings", {
                carrier: c,
                contact,
                payments,
              })
            }
          >
            Сохранить условия
          </button>
          {settings.feedback}
        </div>
      </details>
      <h3>Счета</h3>
      {d.invoices.length ? (
        <div className="ad-list">
          {d.invoices.map((x: Data) => (
            <div className="ad-item ad-record" key={x.id}>
              <div className="ad-meta">
                <strong>{rub(x.price)}</strong>
                <Tag state={x.paid ? "active" : "pending"}>
                  {x.paid
                    ? "Оплачен"
                    : invoiceState(x) === "closed"
                      ? "Закрыт"
                      : "Ожидает оплаты"}
                </Tag>
              </div>
              <small>
                № {x.id} · {stamp(x.created)} · слотов {x.slots}
              </small>
              <BillActions x={x} />
            </div>
          ))}
        </div>
      ) : (
        <div className="ad-empty">Счетов пока нет</div>
      )}
    </>
  );
}
