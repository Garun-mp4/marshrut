import { useContext, useState, useEffect } from "react";
import {
  Link,
  useParams,
  useSearchParams,
  useNavigate,
} from "react-router-dom";
import {
  BusFront,
  CalendarDays,
  Route,
  UserRound,
  Phone,
  Armchair,
  Wallet,
  CreditCard,
  Ticket,
  Bell,
  Star,
  ShieldCheck,
  Eye,
  ChevronRight,
  Settings2,
  ArrowRight,
  LogOut,
} from "lucide-react";
import {
  Session,
  Title,
  Field,
  useData,
  useAction,
  Wait,
  Tick,
  logout,
  stamp,
} from "./ui";
import { NewPhone } from "./Account";
import { Driver } from "./Driver";
import { type Data } from "./net";
import { Garage } from "./Garage";
import { Schedule } from "./Company";
import { DriverCard, Reviews, PhotoInput, jpeg } from "./DriverCard";
import "./workspace.css";

const home = "/app/driver";
const url = (key: string) => (key === "trips" ? home : home + "/cab/" + key);
const pages: Record<string, [string, typeof BusFront]> = {
  trips: ["Рейсы", Route],
  garage: ["Машины", BusFront],
  schedule: ["График", CalendarDays],
  profile: ["Профиль", UserRound],
  personal: ["О себе", UserRound],
  contacts: ["Контакты", Phone],
  seats: ["Схема салона", Armchair],
  routes: ["Маршруты", Route],
  fares: ["Тарифы", Wallet],
  booking: ["Бронирование", Ticket],
  payment: ["Оплата", CreditCard],
  alerts: ["Уведомления", Bell],
  ratings: ["Рейтинг и отзывы", Star],
  security: ["Безопасность", ShieldCheck],
  preview: ["Публичный профиль", Eye],
  setup: ["Первая настройка", Settings2],
};
function Menu({ keys }: { keys: string[] }) {
  return (
    <div className="work-menu">
      {keys.map((key) => {
        const [label, Icon] = pages[key];
        return (
          <Link key={key} className="work-link" to={url(key)}>
            <Icon size={20} />
            <span className="grow">{label}</span>
            <ChevronRight size={17} />
          </Link>
        );
      })}
    </div>
  );
}
function Security({ c }: { c: number }) {
  const q = useData("work?carrier=" + c + "&sessions=1"),
    a = useAction();
  const [old, O] = useState(""),
    [pin, P] = useState(""),
    [repeat, R] = useState("");
  if (!q.data) return <Wait q={q} />;
  return (
    <div className="panel stack">
      <NewPhone />
      <h2>PIN сотрудника</h2>
      <small>
        {q.data.customPin
          ? "Установлен личный PIN"
          : "Начальный PIN для демо — 2718"}
        . Смена завершит остальные сеансы этого аккаунта.
      </small>
      <Field
        label="Текущий PIN"
        type="password"
        inputMode="numeric"
        value={old}
        on={O}
      />
      <Field
        label="Новый PIN · 4–8 цифр"
        type="password"
        inputMode="numeric"
        value={pin}
        on={P}
      />
      <Field
        label="Повторите PIN"
        type="password"
        inputMode="numeric"
        value={repeat}
        on={R}
      />
      {repeat && pin !== repeat && <small>PIN не совпадают</small>}
      <button
        disabled={a.busy || !old || pin !== repeat || !/^\d{4,8}$/.test(pin)}
        onClick={() =>
          a.run(
            "work",
            { carrier: c, op: "pin", pin, old },
            () => {
              P("");
              O("");
              R("");
            },
            "PIN изменён",
          )
        }
      >
        Сменить PIN
      </button>
      {a.feedback}
      <h3>Активные сеансы</h3>
      {q.data.sessions.map((x: Data, i: number) => (
        <div className="inset" key={i}>
          <b>{x.current ? "Это устройство" : "Другой сеанс"}</b>
          <small>{x.since && stamp(x.since)}</small>
          <small>{x.agent || "Браузер"}</small>
        </div>
      ))}
      <button
        className="soft"
        disabled={a.busy || q.data.sessions.length < 2}
        onClick={() =>
          confirm("Завершить все сеансы, кроме текущего?") &&
          a.run(
            "work",
            { carrier: c, op: "close-sessions" },
            undefined,
            "Другие сеансы закрыты",
          )
        }
      >
        Закрыть другие сеансы
      </button>
    </div>
  );
}
function Settings({ d, c, section }: any) {
  const u = useContext(Session),
    a = useAction(),
    nav = useNavigate();
  const first = section === "setup";
  const [uploading, busyUpload] = useState(false);
  const keyName = "setup:" + u.id + ":" + c + ":" + (d.p.revision || 0);
  const [draft] = useState(() =>
    first ? JSON.parse(sessionStorage.getItem(keyName) || "null") : null,
  );
  const [step, T] = useState<number>(draft?.step || 0),
    [p, S] = useState<Data>({
      name: u.name === "Пассажир" ? "" : u.name,
      years: 0,
      ...d.p,
      ...draft?.p,
    }),
    [photo, I] = useState(draft?.photo ?? d.public.avatar);
  useEffect(() => {
    if (first && !a.busy && keyName.endsWith(":" + (p.revision || 0))) {
      try {
        sessionStorage.setItem(keyName, JSON.stringify({ step, p, photo }));
      } catch {
        /* Continue even if session storage is full. */
      }
    }
  }, [first, step, keyName, p, photo, a.busy]);
  const edit = (key: string) => (v: any) =>
    S((s: Data) => ({ ...s, [key]: v }));
  const screen = first
    ? ["personal", "contacts", "alerts", "preview"][step]
    : section;
  const valid =
    screen === "personal"
      ? !!p.name.trim() &&
        Number.isInteger(p.years) &&
        p.years >= 0 &&
        p.years <= 80
      : screen !== "contacts" ||
        !p.showTelegram ||
        /^[a-zA-Z0-9_]{5,32}$/.test(p.telegram || "");
  const go = (n: number) => {
    T(n);
    window.scrollTo(0, 0);
  };
  const save = () =>
    a.run(
      "work",
      {
        ...(first || screen === "personal"
          ? p
          : screen === "contacts"
            ? {
                showPhone: !!p.showPhone,
                showTelegram: !!p.showTelegram,
                telegram: p.telegram || "",
              }
            : {
                confirmed: p.confirmed ?? true,
                cancel: p.cancel ?? true,
                reminder: p.reminder ?? true,
              }),
        revision: p.revision || 0,
        op: "settings",
        carrier: c,
        ready: first || !!p.ready,
      },
      (x) => {
        edit("revision")(x.revision);
        if (first) {
          sessionStorage.removeItem(keyName);
          nav(url(d.editor ? "garage" : "trips"), { replace: true });
        }
      },
    );
  return (
    <div className="panel stack">
      {first && (
        <>
          <div className="row">
            <small>Шаг {step + 1} из 4</small>
            <Link to={home}>К рейсам</Link>
          </div>
          <progress max="4" value={step + 1} />
          <h2>
            {
              [
                "Как вас представить?",
                "Как с вами связаться?",
                "Что вам напоминать?",
                "Как видит пассажир",
              ][step]
            }
          </h2>
        </>
      )}
      {screen === "personal" && (
        <>
          <PhotoInput
            uploading={busyUpload}
            label="Фото профиля"
            image={photo}
            carrier={c}
            on={(id: string, data: string) => {
              I(data);
              edit("avatar")(id);
            }}
          />
          <Field
            label="Имя и фамилия для пассажиров"
            placeholder="Артём Примеров"
            value={p.name}
            on={edit("name")}
            maxLength={70}
          />
          <Field
            label="Стаж за рулём, лет"
            type="number"
            inputMode="numeric"
            min={0}
            max={80}
            value={p.years}
            on={edit("years")}
          />
          <label>
            О себе · необязательно
            <textarea
              rows={3}
              maxLength={350}
              value={p.about || ""}
              placeholder="Расскажите о поездках и помощи с багажом"
              onChange={(e) => edit("about")(e.target.value)}
            />
          </label>
          <small>
            Имя, фото, стаж и описание будут видны в карточке рейса. В демо
            используйте вымышленные сведения.
          </small>
          {!valid && (
            <small role="alert">Укажите имя и стаж от 0 до 80 лет</small>
          )}
        </>
      )}
      {screen === "contacts" && (
        <>
          <p>Номер для входа · +{u.phone}</p>
          <Tick value={p.showPhone} on={edit("showPhone")}>
            Показывать телефон пассажирам
          </Tick>
          <Field
            label="Telegram · имя без @"
            value={p.telegram}
            on={(v: string) => edit("telegram")(v.replace(/^@/, "").trim())}
            maxLength={32}
          />
          <Tick value={p.showTelegram} on={edit("showTelegram")}>
            Показывать ссылку на Telegram
          </Tick>
          {!valid && (
            <small role="alert">
              Введите от 5 до 32 латинских букв, цифр или знаков _
            </small>
          )}
          <small>
            Включённые контакты доступны всем, кто открыл рейс, даже без входа.
            По умолчанию они скрыты.
          </small>
          {!first && <Link to={url("security")}>Изменить номер входа →</Link>}
        </>
      )}
      {screen === "alerts" && (
        <>
          <small>
            События в кабинете обновляются каждые 30 секунд, пока он открыт. Без
            СМС и системных уведомлений.
          </small>
          {["confirmed", "cancel", "reminder"].map((k, i) => (
            <Tick key={k} value={p[k] ?? true} on={edit(k)}>
              {
                ["Новая бронь", "Отмена брони", "Отправление в ближайший час"][
                  i
                ]
              }
            </Tick>
          ))}
        </>
      )}
      {screen === "preview" && (
        <>
          <DriverCard
            data={{
              ...d.public,
              name: p.name,
              avatar: photo,
              years: p.years,
              about: p.about,
              phone: p.showPhone ? u.phone : "",
              telegram: p.showTelegram ? p.telegram : "",
            }}
          />
          <small>
            {d.editor
              ? "Далее можно выбрать машину или собрать новый салон."
              : "Автомобили и график назначает перевозчик."}
          </small>
        </>
      )}
      {a.feedback}
      <div className="actions work-next">
        {first && step > 0 && (
          <button className="soft" onClick={() => go(step - 1)}>
            Назад
          </button>
        )}
        <button
          disabled={a.busy || uploading || !valid}
          onClick={() => (first && step < 3 ? go(step + 1) : save())}
        >
          {first && step < 3 ? "Далее" : first ? "Завершить" : "Сохранить"}
        </button>
      </div>
    </div>
  );
}
function Alerts({ items }: any) {
  return (
    <div className="panel stack">
      <h3>События рейсов</h3>
      {!items.length && <p>Пока нет событий</p>}
      {items.map((item: Data, i: number) => (
        <Link className="work-link" to={home + "/" + item.trip} key={i}>
          <Bell size={18} />
          <span className="grow">
            {item.kind === "reminder"
              ? "Скоро выезд"
              : item.kind === "cancel"
                ? "Отмена брони"
                : "Новая бронь"}{" "}
            · № {item.trip}
            <small>{stamp(item.time)}</small>
          </span>
          <ChevronRight />
        </Link>
      ))}
    </div>
  );
}
function Planner({ c, u, vehicle }: any) {
  const q = useData("company?id=" + c);
  if (!q.data) return <Wait q={q} />;
  const d = q.data;
  if (!d.vehicles.length)
    return (
      <Link className="btn" to={url("garage")}>
        Сначала добавьте автобус
      </Link>
    );
  if (d.stops.length < 2)
    return <p>Попросите администратора добавить остановки.</p>;
  return (
    <Schedule
      user={u.id}
      c={c}
      vehicle={vehicle}
      d={{
        ...d,
        patterns: d.patterns.filter((x: Data) => x.spec.driver === u.id),
      }}
    />
  );
}
export function Workspace() {
  const u = useContext(Session),
    { section = "trips" } = useParams(),
    [params] = useSearchParams(),
    nav = useNavigate();
  const roles = (u.roles || []).filter((r: Data) => r.role === "driver");
  const [cid, choose] = useState(
    Number(params.get("carrier") || sessionStorage.getItem("work:" + u.id)),
  );
  const role = roles.find((r: Data) => r.carrier_id === cid) || roles[0],
    c = role?.carrier_id;
  useEffect(() => {
    if (c) sessionStorage.setItem("work:" + u.id, String(c));
  }, [c, u.id]);
  const needsFleet = [
    "garage",
    "seats",
    "booking",
    "payment",
    "fares",
  ].includes(section);
  const q = useData(
    c ? "work?carrier=" + c + (needsFleet ? "&fleet=1" : "") : "",
    needsFleet ? 0 : 30000,
  );
  if (!role)
    return (
      <div className="narrow panel stack">
        <h2>Нужно приглашение</h2>
        <p>
          Попросите владельца прислать ссылку на ваш номер. Если вы вошли в
          другой аккаунт, смените его.
        </p>
        <button onClick={logout}>Сменить аккаунт</button>
      </div>
    );
  const d = q.data;
  if (!d) return <Wait q={q} />;
  const fleet = ["garage", "seats", "booking", "payment"].includes(section),
    plan = ["schedule", "routes", "fares"].includes(section);
  const tab = fleet
    ? "garage"
    : plan
      ? "schedule"
      : section === "trips"
        ? "trips"
        : "profile";
  return (
    <div className="work narrow stack" key={section + c}>
      <nav aria-label="Кабинет водителя" className="work-tabs">
        {["trips", "garage", "schedule", "profile"].map((k) => {
          const [title, Icon] = pages[k];
          return (
            <Link
              key={k}
              to={url(k)}
              aria-current={tab === k ? "page" : undefined}
            >
              <Icon size={22} />
              {title}
            </Link>
          );
        })}
      </nav>
      {roles.length > 1 && (
        <Field
          value={c}
          label="Перевозчик"
          options={roles.map((r: Data) => [r.carrier_id, r.carrier__name])}
          on={(v: string) => {
            choose(+v);
            nav(url(section));
          }}
        />
      )}
      {section !== "trips" && (
        <Title
          small={role.carrier__name}
          back={
            section === tab || section === "setup" ? undefined : url("profile")
          }
        >
          {pages[section]?.[0] || "Кабинет"}
        </Title>
      )}
      {section === "trips" && (
        <>
          {d && !d.p.ready && (
            <Link to={url("setup")} className="work-intro">
              <span>
                <small>{role.carrier__name}</small>
                <b>Настроить кабинет</b>
                <small>Профиль и связь · 4 шага</small>
              </span>
              <ArrowRight />
            </Link>
          )}
          {d?.alerts.length > 0 && (
            <Link to={url("alerts")} className="work-link">
              <Bell />
              <span className="grow">События рейсов · {d.alerts.length}</span>
              <ChevronRight />
            </Link>
          )}
          <Driver carrier={c} />
        </>
      )}
      {section === "profile" && (
        <>
          <Link className="work-link" to={url("personal")}>
            <div className="avatar">
              {d.public.avatar ? (
                <img src={jpeg(d.public.avatar)} alt="" />
              ) : (
                <UserRound />
              )}
            </div>
            <span className="grow">
              {d.public.name}
              <small>
                {role.carrier__name} ·{" "}
                {d.editor ? "Можно менять парк и график" : "Назначенные рейсы"}
              </small>
            </span>
            <ChevronRight />
          </Link>
          {!d.p.ready && (
            <Link className="btn" to={url("setup")}>
              Начать настройку
            </Link>
          )}
          <Menu keys={["personal", "contacts", "preview", "ratings"]} />
          <Menu
            keys={[
              "garage",
              "seats",
              "routes",
              "schedule",
              "fares",
              "booking",
              "payment",
            ]}
          />
          <Menu keys={["alerts", "security"]} />
          <Link className="plain" to="/app/profile">
            Пассажирский профиль
          </Link>
          <button className="plain" onClick={logout}>
            <LogOut size={18} />
            Выйти
          </button>
        </>
      )}
      {fleet && (
        <Garage
          d={d}
          c={c}
          driver={u.id}
          editable={d.editor}
          start={
            section === "seats"
              ? 2
              : section === "payment"
                ? 5
                : section === "booking"
                  ? 4
                  : 1
          }
        />
      )}
      {plan &&
        (d.editor ? (
          <>
            {section === "fares" && (
              <>
                <p>
                  Стоимость поездки задаётся на втором шаге для каждой пары
                  остановок.
                </p>
                <Garage d={d} c={c} driver={u.id} start={3} />
              </>
            )}
            <Planner c={c} u={u} vehicle={Number(params.get("vehicle"))} />
          </>
        ) : (
          <>
            <div className="panel">
              Выезды и тарифы задаёт диспетчер. Для изменений попросите
              владельца дать доступ к парку и расписанию.
            </div>
            <Driver carrier={c} details />
          </>
        ))}
      {["setup", "personal", "contacts", "alerts"].includes(section) && (
        <Settings d={d} c={c} section={section} />
      )}
      {section === "alerts" && <Alerts items={d.alerts} />}
      {section === "ratings" && (
        <div className="panel">
          <Reviews data={d.public} />
        </div>
      )}
      {section === "preview" && (
        <div className="panel stack">
          <DriverCard data={d.public} />
          <Link to={url("personal")}>Редактировать профиль</Link>
        </div>
      )}
      {section === "security" && <Security c={c} />}
    </div>
  );
}
