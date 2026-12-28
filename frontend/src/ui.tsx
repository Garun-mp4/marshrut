import {
  createContext,
  useContext,
  useState,
  useRef,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import blackLogo from "./assets/logo-black-no-bg.svg";
import whiteLogo from "./assets/logo-white-no-bg.svg";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  Menu,
  X,
  ArrowRight,
  Armchair,
  LockKeyhole,
  Clock3,
  Ban,
  MoveUp,
  MapPin,
} from "lucide-react";
import { api, db, device, type Data } from "./net";
export const Session = createContext<Data>({});
export function useData(key: string, interval = 0) {
  return useQuery<Data>({
    queryKey: [key],
    queryFn: () => api(key),
    enabled: !!key,
    retry: 1,
    refetchInterval: interval || false,
  });
}
export function useAction() {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const client = useQueryClient(),
    pending = useRef(false),
    last = useRef({ key: "", body: "" });
  async function run(
    path: string,
    data: Data = {},
    done?: (x: Data) => void,
    msg = "Сохранено",
  ) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const body = path + JSON.stringify(data);
    if (last.current.body !== body)
      last.current = { body, key: crypto.randomUUID() };
    try {
      const x = await api(path, data, last.current.key);
      last.current.body = "";
      await client.invalidateQueries();
      done?.(x);
      setNotice(msg);
    } catch (e: any) {
      setError(
        e.status
          ? e.message
          : "Нет ответа. Проверьте подключение и повторите действие.",
      );
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }
  return {
    run,
    busy,
    error,
    feedback: <Feedback error={error} notice={busy ? "Сохраняем…" : notice} />,
  };
}
export function Feedback({
  error,
  notice,
}: {
  error?: string;
  notice?: string;
}) {
  return error ? (
    <p className="alert" role="alert">
      {error}
    </p>
  ) : notice ? (
    <p className="note" role="status">
      {notice}
    </p>
  ) : null;
}
export function Wait({ q }: { q: any }) {
  return (
    <div className="panel">
      {q.isError || q.isPaused ? (
        <>
          <p>Не удалось загрузить данные. Проверьте сеть и доступ.</p>
          <button onClick={() => q.refetch()}>Повторить</button>
        </>
      ) : (
        <span role="status">Загружаем…</span>
      )}
    </div>
  );
}
export function Brand() {
  return (
    <Link className="brand" to="/">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcSet={whiteLogo} />
        <img src={blackLogo} width="42" height="20" alt="" />
      </picture>
      MARSHRUT
    </Link>
  );
}
export function Header() {
  const u = useContext(Session),
    [open, set] = useState(false);
  const links = [
    ["Поиск", "/app"],
    ["Мои поездки", "/app/orders"],
    ["Перевозчикам", "/app/business"],
    ...(u.roles?.some((r: Data) => r.role === "driver")
      ? [["Водитель", "/app/driver"]]
      : []),
    ...(u.roles || [])
      .filter((r: Data) => r.role !== "driver" || r.editor)
      .map((r: Data) => [
        r.role === "owner"
          ? "Управление"
          : r.role === "driver"
            ? "Расписание"
            : "Диспетчерская",
        r.role === "driver"
          ? "/app/driver/cab/schedule?carrier=" + r.carrier_id
          : "/app/company/" + r.carrier_id,
      ]),
    ...(u.admin ? [["Платформа", "/app/admin"]] : []),
  ];
  return (
    <header className="appbar">
      <div className="row wrap">
        <Brand />
        <nav className={open ? "open" : ""}>
          {links.map(([name, url]) => (
            <Link key={name + url} onClick={() => set(false)} to={url}>
              {name}
            </Link>
          ))}
        </nav>
        <Link
          className="account"
          to={
            u.roles?.some((r: Data) => r.role === "driver")
              ? "/app/driver/cab/profile"
              : "/app/profile"
          }
        >
          {u.name || (!navigator.onLine ? "Офлайн" : "Войти")}
        </Link>
        <button
          className="burger plain"
          aria-label="Меню"
          onClick={() => set(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}
export function Title({
  children,
  back,
  small,
}: {
  children: ReactNode;
  back?: string | (() => void);
  small?: string;
}) {
  const nav = useNavigate();
  return (
    <div className="heading">
      {back && (
        <button
          className="plain"
          onClick={() => (typeof back === "string" ? nav(back) : back())}
        >
          <ChevronLeft size={17} /> Назад
        </button>
      )}{" "}
      {small && <small>{small}</small>}
      <h1>{children}</h1>
    </div>
  );
}
export function Field({
  label,
  value,
  on,
  type = "text",
  options,
  ...props
}: any) {
  return (
    <label>
      {label}
      {options ? (
        <select
          value={value ?? ""}
          onChange={(e) => on(e.target.value)}
          {...props}
        >
          {options.map((v: any) => (
            <option
              key={v?.[0] && Array.isArray(v) ? v[0] : String(v)}
              value={Array.isArray(v) ? v[0] : v}
            >
              {Array.isArray(v) ? v[1] : v}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...props}
          type={type}
          value={value ?? ""}
          onChange={(e) =>
            on(type === "number" ? Number(e.target.value) : e.target.value)
          }
        />
      )}
    </label>
  );
}
export function Tick({ value, on, children }: any) {
  return (
    <label className="tick">
      <input
        type="checkbox"
        checked={!!value}
        onChange={(e) => on(e.target.checked)}
      />
      {children}
    </label>
  );
}
export const rub = (n: number) => (n / 100).toLocaleString("ru") + " ₽";
export const date = (s: string) =>
  new Date(s).toLocaleDateString("ru", { day: "numeric", month: "long" });
export const today = (n = 0) =>
  new Date(Date.now() + n * 86400000 + 14400000).toISOString().slice(0, 10);
export const time = (s: Data, delay = 0) =>
  new Date(Date.parse(s.at) + delay * 60000).toLocaleTimeString("ru", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: s.zone,
  });
export const stamp = (s: string) =>
  new Date(s).toLocaleString("ru", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export const phase: Data = {
  ready: "По расписанию",
  road: "В пути",
  arrived: "Посадка",
  closed: "Посадка закрыта",
  done: "Завершён",
};
export function TripName({ t }: any) {
  return (
    <>
      {t.stops[t.a ?? 0].city} <ArrowRight size="1em" />{" "}
      {t.stops[t.b ?? t.stops.length - 1].city}
    </>
  );
}
export function Point({ stop: s }: any) {
  return (
    <a
      className="point"
      target="_blank"
      rel="noreferrer"
      href={"https://yandex.ru/maps/?text=" + encodeURIComponent(s.coords)}
    >
      <img alt="Учебный ориентир" src="/media/stop320.webp" />
      <div>
        <b>{s.address}</b>
        <p>{s.landmark}</p>
        <span className="action-text">
          <MapPin size={16} /> На карте · {s.coords}
        </span>
      </div>
    </a>
  );
}
const types: Data = {
  free: ["Свободно", null],
  selected: ["Выбрано", Check],
  taken: ["Занято", LockKeyhole],
  hold: ["Удержание", Clock3],
  offline: ["Только у перевозчика", Ban],
};
export function Cabin({
  bus,
  taken = {},
  selected = [],
  on,
  list = false,
  edit,
}: any) {
  function chair(n: number, i: number, row: number[]) {
    if (edit) {
      const label =
        n > 0
          ? "Место " + n + (bus.quota.includes(n) ? "" : " · резерв")
          : n === -1
            ? "Проход"
            : n === -2
              ? "Дверь"
              : "Пусто";
      return (
        <button
          key={i}
          type="button"
          aria-label={label + ", ряд " + (bus.rows.indexOf(row) + 1)}
          className={
            "chair " +
            (n <= 0 ? "empty-cell" : bus.quota.includes(n) ? "free" : "offline")
          }
          onClick={() => edit(bus.rows.indexOf(row), i)}
        >
          {n > 0 ? n : n === -2 ? "Дверь" : n === -1 ? "↕" : "+"}
          {n > 0 && !bus.quota.includes(n) && <Ban size={12} />}
        </button>
      );
    }
    if (n <= 0)
      return (
        <span key={i} className="gap">
          {n === -2 ? "Дверь" : ""}
        </span>
      );
    const status = selected.includes(n) ? "selected" : taken[n] || "free";
    const [label, Icon] = types[status];
    const desc = i === 0 || i === row.length - 1 ? "у окна" : "у прохода";
    return (
      <button
        type="button"
        className={"chair " + status}
        key={i}
        aria-label={"Место " + n + ", " + desc + ", " + label}
        aria-pressed={status === "selected"}
        disabled={!on || !!taken[n]}
        onClick={() => on(n)}
      >
        {n}
        {Icon && <Icon size={14} />}
        {list && (
          <small>
            {desc} · {label}
          </small>
        )}
      </button>
    );
  }
  return (
    <div className="center">
      <div className={list ? "seatlist" : "cabin"}>
        <div className="cockpit">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <circle cx="12" cy="12" r="2" />
            <path d="M2 10h4l4 2m4 0 4-2h4M12 14v8" />
          </svg>
          <span>
            <MoveUp size={16} /> Вперёд
          </span>{" "}
          <span>Дверь ↗</span>
        </div>
        {bus.rows.map((r: number[], i: number) => (
          <div className="seatrow" key={i} data-columns={r.length}>
            {r.map((n, j) => chair(n, j, r))}
          </div>
        ))}
        <small>
          Задний ряд · {bus.rows.at(-1).filter((n: number) => n > 0).length}{" "}
          {
            ["мест", "место", "места", "места", "места", "мест", "мест"][
              bus.rows.at(-1).filter((n: number) => n > 0).length
            ]
          }
        </small>
      </div>
      {!edit && (
        <div className="legend">
          {Object.entries(types).map(([k, [text, I]]) => (
            <span key={k}>
              <i className={k}>
                {I ? <I size={13} /> : <Armchair size={14} />}
              </i>
              {text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
export const demoPeople = [
  "Пассажир",
  "Водитель проходящего",
  "Водитель",
  "Диспетчер",
  "Владелец",
  "Администратор",
  "Водитель 2Б",
  "Водитель 2А",
  "Диспетчер 2",
  "Владелец 2",
];
export function Login() {
  const [phone, setPhone] = useState("+70000000000"),
    [code, setCode] = useState(""),
    [pin, setPin] = useState(""),
    [ch, setCh] = useState<Data>();
  const a = useAction();
  return (
    <form
      className="panel stack narrow"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ch) a.run("auth/challenges", { phone, device }, setCh, "");
        else
          a.run("auth/verify", { id: ch.id, code, pin, device }, () => {}, "");
      }}
    >
      <h2>Вход по телефону</h2>
      <p>
        Учебная версия. Используйте вымышленные данные. СМС остаются в
        симуляторе.
      </p>
      {!ch ? (
        <>
          <Field
            label="Выбрать демоаккаунт"
            options={[
              ...demoPeople.map((x, i) => ["+7000000000" + i, x]),
              ["", "Другой номер"],
            ]}
            value={
              demoPeople.some((_, i) => phone === "+7000000000" + i)
                ? phone
                : ""
            }
            on={setPhone}
          />
          <Field label="Телефон" value={phone} on={setPhone} type="tel" />
          <button disabled={a.busy}>Получить код</button>
        </>
      ) : (
        <>
          <b>Код в симуляторе · {ch.demo}</b>
          <Field
            label="Код из СМС"
            inputMode="numeric"
            autoFocus
            value={code}
            on={setCode}
          />
          <Field
            label="PIN сотрудника · изначально 2718"
            type="password"
            inputMode="numeric"
            value={pin}
            on={setPin}
          />
          <button disabled={a.busy}>Войти</button>
          <button
            type="button"
            className="plain"
            onClick={() => setCh(undefined)}
          >
            Изменить номер
          </button>
        </>
      )}
      {a.feedback}
    </form>
  );
}
export function Gate({ children }: any) {
  return useContext(Session).id ? children : <Login />;
}
export function Identity({ p, set }: any) {
  const fields: Data = {
    name: "Фамилия, имя, отчество при наличии",
    birth: "Дата рождения",
    type: "Документ",
    number: "Номер документа",
    gender: "Пол",
    country: "Гражданство",
  };
  return (
    <div className="formgrid">
      {Object.keys(fields).map((k) => (
        <Field
          key={k}
          label={fields[k]}
          value={p[k]}
          type={k === "birth" ? "date" : "text"}
          options={
            k === "type"
              ? ["Паспорт", "Свидетельство о рождении", "Другой"]
              : k === "gender"
                ? ["Мужской", "Женский"]
                : undefined
          }
          on={(v: string) => set({ ...p, [k]: v })}
        />
      ))}
      <button
        className="plain"
        onClick={() =>
          set({
            ...p,
            name: "Руслан Примеров",
            birth: "1995-02-01",
            type: "Паспорт",
            number: "DEMO-000",
            gender: "Мужской",
            country: "Россия",
          })
        }
      >
        Заполнить пример
      </button>
    </div>
  );
}
export const blank = { type: "Паспорт", country: "Россия", gender: "Мужской" };
export async function logout() {
  const store = await db;
  if (
    (await store.getAll("local")).some((x) => x.pending?.length) &&
    !confirm("Остались неотправленные отметки. Выйти и удалить их?")
  )
    return;
  await api("auth/logout", {});
  await store.clear("local");
  sessionStorage.clear();
  location.assign("/app");
}
