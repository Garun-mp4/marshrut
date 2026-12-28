import { Shifts } from "./Shifts";
import { useDecision } from "./Decision";
import { useContext, useState, useImperativeHandle } from "react";
import { useParams } from "react-router-dom";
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

export function Company({ platform = false }: any) {
  const { id } = useParams(),
    q = useData(platform ? "platform" : "company?id=" + id, 5000),
    [tab, T] = useState(""),
    [trip, I] = useState(0),
    [day, D] = useState(today());
  const roles = useContext(Session).roles || [],
    owner = roles.some(
      (r: Data) => r.carrier_id === +id! && r.role === "owner",
    );
  if (!q.data) return <Wait q={q} />;
  const d = q.data,
    c = Number(id),
    editor = !platform && !d.config;
  const tabs = platform
    ? [
        "Перевозчики",
        "Справочник",
        "Подписка",
        "Отзывы",
        "Обращения",
        "Доставка",
        "Журнал",
      ]
    : editor
      ? ["Расписание", "Автопарк"]
      : [
          "Рейсы",
          "Смены",
          "Расписание",
          "Автопарк",
          ...(owner ? ["Сотрудники", "Подписка", "Показатели"] : []),
          "Отзывы",
          "Обращения",
          "Доставка",
          "Журнал",
        ];
  const name = tabs.includes(tab) ? tab : tabs[0],
    items = d.trips?.filter((t: Data) => t.day === day) || [],
    t = items.find((x: Data) => x.id === trip) || items[0];
  return (
    <>
      <Title
        small={
          platform
            ? "Управление сервисом"
            : roles.find((r: Data) => r.carrier_id === c)?.carrier__name
        }
      >
        {platform ? "Платформа" : owner ? "Управление" : "Диспетчерская"}
      </Title>
      <div className="tabs row">
        {tabs.map((x) => (
          <button
            key={x}
            aria-pressed={x === name}
            className={x === name ? "dark" : "white"}
            onClick={() => T(x)}
          >
            {x}
          </button>
        ))}
      </div>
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
            {!items.length && <p>Нет выездов на эту дату</p>}
          </aside>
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
            <Schedule d={d} c={c} />
          ) : (
            <Manage
              key={name}
              name={name}
              d={d}
              c={c}
              owner={owner}
              platform={platform}
            />
          )}
        </div>
      )}
    </>
  );
}
function Control({ t, d }: any) {
  const q = useData("trips/" + t.id + "/manifest"),
    a = useAction(),
    [driver, D] = useState(t.driverId),
    [vehicle, V] = useState(t.vehicleId),
    [delay, L] = useState(t.delay);
  const m = q.data;
  if (!m) return <Wait q={q} />;
  const x = m.state,
    r = x.replacement;
  function run(op: string, data: Data = {}) {
    a.run("trips/" + t.id + "/" + op, { ...data, trip: t.id, rev: m!.rev });
  }
  const reason = (op: string, data: Data = {}) => {
    const reason = prompt("Основание и ответственный");
    if (reason) run(op, { ...data, reason });
  };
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
        <button className="soft" onClick={() => reason("assign", { driver })}>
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
                          reason("manual-decision", { seatId: o.id, accept })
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
          <button onClick={() => reason("resume")}>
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
        <button
          className="plain"
          onClick={() => {
            const quota = prompt("Номера через запятую", t.bus.quota.join(","));
            if (!quota) return;
            const units = prompt("Объём", t.bus.units);
            if (units === null) return;
            const mass = prompt("Граммы", t.bus.mass);
            if (mass === null) return;
            run("quota", {
              quota: quota.split(",").map(Number),
              units: Number(units),
              mass: Number(mass),
            });
          }}
        >
          Квота мест и багажа
        </button>
        <button
          className="plain"
          onClick={() => {
            const units = Number(
              prompt("Дополнительный груз на весь путь, ед."),
            );
            if (units)
              run("extra", {
                a: 0,
                b: t.stops.length - 1,
                units,
                mass: units * 10000,
              });
          }}
        >
          Учесть груз
        </button>
        <button
          className="plain"
          onClick={() => {
            const index = x.index,
              s = t.stops[index],
              address = prompt("Новый адрес", s.address);
            if (!address) return;
            const coords = prompt("Координаты", s.coords);
            if (coords === null) return;
            const landmark = prompt("Ориентир", s.landmark);
            if (landmark === null) return;
            run("point", {
              index,
              address,
              coords: coords || s.coords,
              landmark: landmark || s.landmark,
            });
          }}
        >
          Изменить точку
        </button>
        <button className="plain" onClick={() => run("withdraw")}>
          Снять пустой рейс
        </button>
        {m.state.phase === "ready" && m.people.length > 0 && (
          <button
            className="plain"
            onClick={() =>
              run("withdraw", {
                cancelBookings: true,
                summary: t.day + " · мест " + m.people.length,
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
export function Schedule({ d, c, user, vehicle, backRef }: any) {
  const decide = useDecision();
  const [stage, G] = useState(0);
  const go = (v: number) => {
    G(v);
    window.scrollTo(0, 0);
  };
  const a = useAction(),
    [s, S] = useState<Data>({
      from: today(1),
      to: today(7),
      days: [],
      driver: user || drivers(d)[0]?.[0],
      vehicle: vehicle || d.vehicles.at(-1)?.id,
      stops: [
        { id: d.stops[0].id, time: "09:30", offset: 0 },
        { id: d.stops[1].id, time: "13:20", offset: 0 },
      ],
      fares: { "0-1": 145000 },
    });
  useImperativeHandle(backRef, () =>
    stage > 0
      ? () => {
          if (!a.busy) go(stage - 1);
        }
      : null,
  );
  const change = (x: Data) => S({ ...s, ...x });
  const routes = new Map<string, Data>();
  if (user)
    for (const t of d.trips)
      if (t.driverId === user)
        routes.set(t.stops.map((p: Data) => p.id).join("/"), t);
  function copyRoute(t: Data) {
    change({
      edit: undefined,
      stops: t.stops.map((p: Data) => ({
        id: p.id,
        time: p.at.slice(11, 16),
        offset: (Date.parse(p.at.slice(0, 10)) - Date.parse(t.day)) / 86400000,
      })),
      fares: t.fares,
    });
  }
  function stop(i: number, x: Data) {
    change({
      stops: s.stops.map((p: Data, j: number) =>
        i === j ? { ...p, ...x } : p,
      ),
    });
  }
  return (
    <>
      <div className="panel stack">
        <h2>{s.edit ? "Изменить будущие выпуски" : "Новый выезд"}</h2>
        {user && (
          <>
            <small>
              Шаг {stage + 1} из 3 ·{" "}
              {["Маршрут", "Тарифы", "Даты и повторение"][stage]}
            </small>
            <progress max={3} value={stage + 1} />
          </>
        )}
        {(!user || stage === 0) && (
          <>
            {user && routes.size > 0 && (
              <details>
                <summary>Взять маршрут из моих рейсов</summary>
                {[...routes].map(([key, t]) => (
                  <button
                    key={key}
                    className="work-link"
                    onClick={() => copyRoute(t)}
                  >
                    <span>
                      {t.stops.map((p: Data) => p.city).join(" → ")}
                      <small>
                        {t.stops[0].at.slice(11, 16)} · со временем и тарифами
                      </small>
                    </span>
                  </button>
                ))}
              </details>
            )}
            <div className="duo">
              {!user && (
                <Field
                  label="Водитель"
                  value={s.driver}
                  options={drivers(d)}
                  on={(v: string) => change({ driver: +v })}
                />
              )}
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
            {user && (
              <>
                <small>
                  {d.vehicles.find((v: Data) => v.id === s.vehicle)?.spec.name}{" "}
                  · версия {s.vehicle}
                </small>
                {s.stops.length === 2 && (
                  <button
                    className="soft"
                    onClick={() =>
                      change({
                        stops: s.stops.map((p: Data, i: number) => ({
                          ...p,
                          id: s.stops[1 - i].id,
                        })),
                      })
                    }
                  >
                    Поменять направление
                  </button>
                )}
              </>
            )}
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
                <Field
                  label={"Остановка " + (i + 1)}
                  value={p.id}
                  options={d.stops.map((x: Data) => [
                    x.id,
                    x.detail.city + " · " + x.detail.address,
                  ])}
                  on={(v: string) => stop(i, { id: +v })}
                />
                {user && (
                  <small>
                    {d.stops.find((x: Data) => x.id === p.id)?.detail.address}
                  </small>
                )}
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
            {user && (
              <button
                disabled={!s.vehicle || s.stops.some((p: Data) => !p.time)}
                onClick={() => go(1)}
              >
                К тарифам
              </button>
            )}
          </>
        )}
        {(!user || stage === 1) && (
          <>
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
                                d.stops.find(
                                  (x: Data) => x.id === s.stops[n].id,
                                )?.detail.city,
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
            {user && (
              <div className="actions">
                <button className="soft" onClick={() => go(0)}>
                  Назад
                </button>
                <button
                  disabled={!Object.values(s.fares).some((n) => Number(n) > 0)}
                  onClick={() => go(2)}
                >
                  К датам
                </button>
              </div>
            )}
          </>
        )}
        {(!user || stage === 2) && (
          <>
            <Field
              label="Дата"
              min={s.edit ? undefined : today()}
              value={s.from}
              type="date"
              on={(from: string) => change({ from })}
            />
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
            {user && (
              <div className="inset stack">
                <b>
                  {d.vehicles.find((v: Data) => v.id === s.vehicle)?.spec.name}
                </b>
                {s.stops.map((p: Data, i: number) => (
                  <small key={i}>
                    {p.time} ·{" "}
                    {d.stops.find((x: Data) => x.id === p.id)?.detail.city}
                  </small>
                ))}
                <small>
                  Тарифы ·{" "}
                  {Object.values(s.fares)
                    .map((v: any) => rub(v))
                    .join(", ")}
                </small>
              </div>
            )}
            <button
              disabled={
                a.busy ||
                !s.driver ||
                !s.vehicle ||
                !s.from ||
                (!!s.days.length && (!s.to || s.to < s.from))
              }
              onClick={() =>
                a.run(
                  s.edit ? "company/revise" : "company/publish",
                  {
                    carrier: c,
                    spec: s,
                    id: s.edit,
                  },
                  undefined,
                  s.edit ? "Шаблон обновлён" : "Сохранено в учебном расписании",
                )
              }
            >
              {s.edit ? "Обновить шаблон" : "Опубликовать в демо"}
            </button>
            {s.edit && (
              <button className="plain" onClick={() => change({ edit: null })}>
                Сделать копию
              </button>
            )}
            {user && (
              <button className="soft" onClick={() => go(1)}>
                Назад
              </button>
            )}
            {a.feedback}
          </>
        )}
      </div>
      {d.patterns.map((p: Data) => (
        <div className="panel row" key={p.id}>
          {p.spec.from} — {p.spec.to}
          <button
            className="plain"
            onClick={() => {
              G(0);
              S({ ...p.spec, edit: p.id });
              window.scrollTo(0, 0);
            }}
          >
            Изменить
          </button>
          <CommandButton path="company/pause" body={{ carrier: c, id: p.id }}>
            {p.paused ? "Возобновить" : "Пауза"}
          </CommandButton>
        </div>
      ))}
    </>
  );
}
function statusName(v: string) {
  return (
    (
      {
        driver: "Водитель",
        owner: "Владелец",
        dispatch: "Диспетчер",
        active: "Подтверждён",
        suspended: "Продажи приостановлены",
        pending: "На проверке",
        rejected: "Отклонён",
        waiting: "Ждём квитанцию",
        failed: "Сбой",
        queued: "В очереди",
        paid: "Оплата",
        board: "Посадка",
        exit: "Выход",
        arrive: "Прибытие",
        close: "Закрытие посадки",
        depart: "Выезд",
        delay: "Задержка",
        holds: "Удержание",
        orders: "Бронь",
        cancel: "Отмена",
        ticket: "Билет",
        replacement: "Замена автобуса",
        ack: "Сверка",
        bag: "Багаж",
        assign: "Назначение",
        absent: "Неявка",
        invite: "Приглашение",
        accept: "Принято приглашение",
        contact: "Контакт",
        inspect: "Проверка",
        vehicle: "Машина",
        publish: "Публикация",
        resolve: "Решение",
        apply: "Заявка",
        expired: "Срок истёк",
        blocks: "Блокировка",
        "phone-orders": "Звонок",
        "manifest-receipts": "Квитанция",
        undo: "Исправление",
        revoke: "Отзыв доступа",
        quota: "Квота",
        extend: "Продление",
        settings: "Настройки",
        invoice: "Счёт",
        reviews: "Отзыв",
        profile: "Профиль",
      } as Data
    )[v] || v
  );
}
function Manage({ name, d, c, platform, owner }: any) {
  const a = useAction(),
    [out, O] = useState(""),
    [slots, S] = useState(d.slots || 1),
    [form, F] = useState<Data>({ role: "driver", zone: "Europe/Moscow" });
  const field = (k: string, label: string, options?: any[]) => (
    <Field
      key={k}
      label={label}
      options={options}
      value={form[k]}
      on={(v: string) => F({ ...form, [k]: v })}
    />
  );
  const op = (path: string, body: Data = {}) =>
    a.run((platform ? "admin/" : "company/") + path, { carrier: c, ...body });
  const reason = (path: string, id: number, extra: Data = {}) => {
    const reason = prompt("Решение и основание");
    if (reason) op(path, { id, reason, ...extra });
  };
  function list(items: Data[], fn: any) {
    return items.length ? (
      items.map((x) => (
        <section className="listitem stack" key={x.id}>
          {fn(x)}
        </section>
      ))
    ) : (
      <p>Записей пока нет</p>
    );
  }
  return (
    <div className="panel stack">
      <h2>{name}</h2>
      {a.feedback}
      {out && <p className="note">{out}</p>}
      {name === "Перевозчики" &&
        list(d.carriers, (x: Data) => (
          <>
            <h3>
              {x.name} · {statusName(x.state)}
            </h3>
            <p>Слоты · {x.slots}</p>
            <div className="actions">
              <button
                className="soft"
                onClick={() => {
                  const reason = prompt("Основание доступа");
                  if (reason)
                    a.run("admin/inspect", { id: x.id, reason }, (r) =>
                      O(r.details || "Учебная организация"),
                    );
                }}
              >
                Проверить
              </button>
              {["active", "suspended", "rejected"].map((state, i) => (
                <button
                  key={state}
                  onClick={() => reason("carrier", x.id, { state })}
                >
                  {["Одобрить", "Приостановить", "Отклонить"][i]}
                </button>
              ))}
            </div>
          </>
        ))}
      {name === "Справочник" && (
        <>
          {field("city", "Город")}
          {field("zone", "Часовой пояс", ["Europe/Moscow", "Europe/Astrakhan"])}
          {field("address", "Адрес")}
          {field("landmark", "Ориентир")}
          {field("coords", "Координаты")}
          <button onClick={() => op("stop", form)}>Добавить точку</button>
          {list(d.stops, (x: Data) => (
            <p>
              {x.detail.city} · {x.detail.address}
            </p>
          ))}
        </>
      )}
      {name === "Сотрудники" && (
        <>
          {field("phone", "Телефон")}
          {field("role", "Роль", [
            ["driver", "Водитель"],
            ["dispatch", "Диспетчер"],
            ["owner", "Владелец"],
          ])}
          <Tick
            value={form.editor}
            on={(editor: boolean) => F({ ...form, editor })}
          >
            Разрешить менять парк и расписание
          </Tick>
          <button
            onClick={() =>
              a.run("invite", { carrier: c, ...form }, (x) =>
                O(location.origin + "/app/invite#" + x.token),
              )
            }
          >
            Создать ссылку на сутки
          </button>
          {list(d.members, (x: Data) => (
            <div className="row">
              <div>
                {x.user__name} · {statusName(x.role)}
                {x.role === "driver" && (
                  <Tick
                    value={x.editor}
                    on={(editor: boolean) => op("editor", { id: x.id, editor })}
                  >
                    Парк и расписание
                  </Tick>
                )}
              </div>
              <button
                className="plain"
                onClick={() => op("revoke", { id: x.id })}
              >
                Отозвать
              </button>
            </div>
          ))}
        </>
      )}
      {name === "Подписка" && (
        <>
          <p>
            {rub(d.price)} за слот в месяц · {d.days} дней бесплатно с первого
            реального выезда
          </p>
          {platform ? (
            <>
              <button
                onClick={() => {
                  const price = prompt("Цена за слот, ₽");
                  if (!price) return;
                  const days = prompt("Дни пробы");
                  if (!days) return;
                  op("plan", {
                    price: Number(price) * 100,
                    days: Number(days),
                  });
                }}
              >
                Новая версия тарифа
              </button>
            </>
          ) : (
            <>
              <h3>
                {d.slots} слотов ·{" "}
                {d.until ? stamp(d.until) : "пробный период ещё не начался"}
              </h3>
              <Field
                label="Одновременно на линии"
                type="number"
                min="1"
                value={slots}
                on={S}
              />
              <button
                onClick={() => op("invoice", { slots, total: slots * d.price })}
              >
                Согласен · счёт на {rub(slots * d.price)}
              </button>
              {field("contact", "Контакт диспетчера")}
              {field("payments", "Способы оплаты")}
              <button className="soft" onClick={() => op("settings", form)}>
                Сохранить условия
              </button>
            </>
          )}
          {list(d.invoices, (x: Data) => (
            <div className="row">
              № {x.id} · {rub(x.price)} · {x.paid ? "Оплачен" : "Ожидает"}
              {platform && !x.paid && (
                <button onClick={() => op("pay", { id: x.id })}>
                  Платёж получен
                </button>
              )}
            </div>
          ))}
        </>
      )}
      {name === "Показатели" && (
        <>
          <h3>Учебные брони · {d.orders}</h3>
          <p>
            Через сайт · {d.web} · Неявки · {d.missed}
          </p>
          <p>
            Расход СМС по модели · {rub(d.smsUsed * 1200)} ·{" "}
            {rub(Math.round((d.smsUsed * 1200) / d.slots))} на слот
          </p>
          <h3>Реальные поездки</h3>
          <p>
            Уехали на своём месте · {d.stats.same} из {d.stats.answers} ответов.
            Посадок · {d.stats.boarded}. Подтверждённых отказов ·{" "}
            {d.stats.denied}.
          </p>
        </>
      )}
      {name === "Отзывы" &&
        list(d.reviews, (x: Data) => (
          <>
            <b>
              {x.score} ★ · {x.visible ? "Одобрен" : "На проверке"}
            </b>
            <p>{x.detail.text}</p>
            <p>{x.detail.reply}</p>
            {platform ? (
              <div className="actions">
                {[true, false].map((v) => (
                  <button
                    key={String(v)}
                    onClick={() => reason("moderate", x.id, { visible: v })}
                  >
                    {v ? "Опубликовать" : "Скрыть"}
                  </button>
                ))}
              </div>
            ) : (
              <button
                onClick={() => {
                  const text = prompt("Ответ");
                  if (text) op("reply", { id: x.id, text });
                }}
              >
                Ответить
              </button>
            )}
          </>
        ))}
      {name === "Обращения" &&
        list(d.cases, (x: Data) => (
          <>
            <h3>
              № {x.id} · {x.kind}
            </h3>
            <p>
              {x.detail.reason} {x.detail.appeal}
              {x.trip_id && <small> · Рейс № {x.trip_id}</small>}
              {x.detail.action && (
                <small>
                  {" "}
                  · {statusName(x.detail.action)} · событие {x.detail.seq}
                </small>
              )}
            </p>
            {x.closed ? (
              <p>{x.detail.resolution}</p>
            ) : platform ||
              !["Отказ в посадке", "Жалоба на отзыв"].includes(x.kind) ? (
              x.kind === "Отказ в посадке" ? (
                <div className="actions">
                  <button
                    onClick={() => reason("resolve", x.id, { confirmed: true })}
                  >
                    Отказ подтверждён
                  </button>
                  <button
                    className="soft"
                    onClick={() =>
                      reason("resolve", x.id, { confirmed: false })
                    }
                  >
                    Отказ не подтверждён
                  </button>
                </div>
              ) : (
                <button onClick={() => reason("resolve", x.id)}>
                  Зафиксировать решение
                </button>
              )
            ) : (
              <p>На проверке платформы</p>
            )}
          </>
        ))}
      {name === "Доставка" && (
        <>
          <p>
            СМС · {d.smsUsed} отправлено · {d.errors} ошибок · Остаток демо ·{" "}
            {Math.max(0, 10000 - d.smsUsed)} СМС · Ошибок доставки ·{" "}
            {d.failures} · Ответственный — диспетчер
          </p>
          {owner &&
            ["sms", "ticket"].map((k, i) => (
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
                on={(v: string) => op("settings", { [k]: v })}
              />
            ))}
          <details>
            <summary>Квитанции и резервная передача</summary>
            {list(d.receipts, (x: Data) => (
              <p>
                Рейс № {x.trip_id} · {x.receipt} · {x.attempts} попыток
              </p>
            ))}
          </details>
          {list(d.jobs, (x: Data) => (
            <>
              <b>
                № {x.id} · {x.trip_id && "Рейс № " + x.trip_id + " · "}
                {x.kind === "sms" ? "СМС" : "Билетная система"} ·{" "}
                {statusName(x.state)} {x.receipt}
              </b>
              <small>
                Попытки · {x.attempts} ·{" "}
                {x.deadline ? "Срок " + stamp(x.deadline) : stamp(x.due)}
              </small>
              {x.deadline && Date.now() - Date.parse(x.created) > 300000 && (
                <p className="alert">
                  Нет ответа более{" "}
                  {Date.now() - Date.parse(x.created) > 900000 ? 15 : 5} мин
                </p>
              )}
              {!platform && ["failed", "waiting"].includes(x.state) && (
                <button onClick={() => reason("fallback", x.id)}>
                  Резервный канал
                </button>
              )}
            </>
          ))}
        </>
      )}
      {name === "Журнал" &&
        list(d.events, (x: Data) => (
          <>
            <b>
              {statusName(x.kind.split("/").at(-1))} · № {x.trip_id || "—"}
            </b>
            <small>
              {stamp(x.at)} · сотрудник {x.actor_id} · {x.info.reason}
            </small>
          </>
        ))}
    </div>
  );
}
