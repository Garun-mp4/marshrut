import { Entry } from "./Entry";
import { ModeBar, modeFor, modesFor } from "./Modes";
import { useDecision } from "./Decision";
import { decisionFor, type ActionContext } from "./decisions";
import {
  createContext,
  useContext,
  useState,
  useRef,
  useLayoutEffect,
  type ReactNode,
} from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import busFront from "./assets/bus-front.svg";
import busRear from "./assets/bus-rear.svg";
import blackLogo from "./assets/logo-black-no-bg.svg";
import whiteLogo from "./assets/logo-white-no-bg.svg";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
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
  Bell,
  CircleUserRound,
} from "lucide-react";
import { api, db, device, purgeCopies, requestId, type Data } from "./net";
export const Session = createContext<Data>({});
export function useData(key: string, interval = 0, keepPage = false) {
  const q = useQuery<Data>({
    queryKey: [key],
    queryFn: () => api(key),
    enabled: !!key,
    placeholderData: keepPage ? keepPreviousData : undefined,
    retry: (count, error: any) =>
      count < 1 && ![401, 403].includes(error.status),
    refetchInterval: interval || false,
  });
  return q.isError && [401, 403].includes((q.error as any).status)
    ? { ...q, data: undefined }
    : q;
}
export function useAction(context?: ActionContext) {
  const decide = useDecision();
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
    const question = decisionFor(path, data, context);
    if (question) {
      const answer = await decide(question);
      if (!answer) {
        pending.current = false;
        return;
      }
      if (question.input)
        data = { ...data, [question.inputKey || "text"]: answer };
    }
    setBusy(true);
    setError("");
    setNotice("");
    const body = path + JSON.stringify(data);
    if (last.current.body !== body) last.current = { body, key: requestId() };
    try {
      const problem = await context?.beforeWrite?.();
      if (problem) {
        setError(problem);
        return;
      }
      const x = await api(path, data, last.current.key);
      last.current.body = "";
      await client.invalidateQueries();
      done?.(x);
      setNotice(msg);
    } catch (e: any) {
      if (e.status === 409) await client.invalidateQueries();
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
    clearError: () => setError(""),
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
    <div className="request-state" role="status">
      {q.isError || q.isPaused ? (
        <>
          <span className="entry-symbol">
            <Ban size={23} />
          </span>
          <div>
            <b>Не удалось загрузить данные</b>
            <small>
              Проверьте сеть и доступ.{" "}
              {q.error?.status === 403 && (
                <Link to="/app/profile">Проверить аккаунт</Link>
              )}
            </small>
          </div>
          <button onClick={() => q.refetch()}>Повторить</button>
        </>
      ) : (
        <span>Загружаем…</span>
      )}
    </div>
  );
}
export function Brand({ onBlack = false }: { onBlack?: boolean }) {
  return (
    <Link className="brand" to="/">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcSet={whiteLogo} />
        <img
          src={onBlack ? whiteLogo : blackLogo}
          width="42"
          height="20"
          alt=""
        />
      </picture>
      MARSHRUT
    </Link>
  );
}
export function SiteHeader({ children }: { children: ReactNode }) {
  return (
    <header className="appbar">
      <div className="row wrap">
        <Brand onBlack />
        {children}
      </div>
    </header>
  );
}

export function Navigation({
  links,
  account,
}: {
  links: string[][];
  account?: ReactNode;
}) {
  const location = useLocation(),
    navigate = useNavigate();
  const open = location.state?.navigation === true;
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const button = trigger.current!,
      menu = panel.current!;
    const header = button.closest(".appbar")!;
    const background = Array.from(header.parentElement!.children).filter(
      (el): el is HTMLElement =>
        el !== header && el instanceof HTMLElement && !el.inert,
    );
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    background.forEach((el) => (el.inert = true));
    const desktop = matchMedia("(min-width:821px)");
    const close = () => navigate(-1);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
      if (e.key !== "Tab") return;
      const controls = [...menu.querySelectorAll("a"), button];
      const i = controls.indexOf(document.activeElement as HTMLAnchorElement);
      e.preventDefault();
      controls[
        (i + (e.shiftKey ? -1 : 1) + controls.length) % controls.length
      ].focus();
    };
    menu.querySelector("a")?.focus({ preventScroll: true });
    window.addEventListener("keydown", key);
    desktop.addEventListener("change", close);
    if (desktop.matches) close();
    return () => {
      window.removeEventListener("keydown", key);
      desktop.removeEventListener("change", close);
      document.body.style.overflow = previous;
      background.forEach((el) => (el.inert = false));
      if (button.isConnected) button.focus({ preventScroll: true });
    };
  }, [open, navigate]);
  const active = links
    .filter(
      ([, url]) =>
        (location.pathname === url.split("?")[0] ||
          (url !== "/app" && location.pathname.startsWith(url + "/"))) &&
        (!url.includes("?") || url.split("?")[1] === location.search.slice(1)),
    )
    .at(-1);
  return (
    <>
      {open && (
        <div
          className="menu-dismiss"
          onClick={() => navigate(-1)}
          aria-hidden="true"
        />
      )}
      <nav
        ref={panel}
        id="primary-links"
        aria-label="Основные разделы"
        className={open ? "open" : ""}
      >
        {links.map(([name, url]) => (
          <Link
            key={name + url}
            replace={open}
            aria-current={active?.[1] === url ? "page" : undefined}
            to={url}
          >
            {name}
          </Link>
        ))}
      </nav>
      {account}
      <button
        type="button"
        ref={trigger}
        className="burger plain"
        aria-label="Меню"
        aria-expanded={open}
        aria-controls="primary-links"
        onClick={() =>
          open
            ? navigate(-1)
            : navigate(location, {
                state: { ...location.state, navigation: true },
              })
        }
      >
        {open ? <X /> : <Menu />}
      </button>
    </>
  );
}
export function Header() {
  const u = useContext(Session);
  const loc = useLocation();
  const active = modeFor(loc.pathname, u);
  const count = useData(
    u.id && active === "/app" ? "notices?badge=1" : "",
    10000,
  ).data;
  const unread = count?.user === u.id ? count?.unread : 0;
  const modes = modesFor(u);
  const admin = active === "/app/admin";
  const work = active !== "/app";
  const driver = active === "/app/driver";
  const links = [
    ["Поиск", "/app"],
    ["Мои поездки", "/app/orders"],
    ["Перевозчикам", "/app/business"],
  ];
  const account = (
    <Link
      className="account"
      to={driver ? "/app/driver/cab/profile" : "/app/profile"}
      aria-label={
        u.id
          ? (driver ? "Настройки водителя" : "Профиль") +
            (u.name ? ", " + u.name : "")
          : undefined
      }
    >
      {u.id ? (
        <>
          <CircleUserRound size={21} aria-hidden />
          <span>{u.name || "Профиль"}</span>
        </>
      ) : !navigator.onLine ? (
        "Офлайн"
      ) : (
        "Войти"
      )}
    </Link>
  );
  return (
    <>
      <SiteHeader>
        {work ? (
          <>
            {admin && (
              <Link className="leave-admin" to="/app/profile">
                Выйти из режима администратора
              </Link>
            )}
            {!admin && (
              <div className="work-account">
                {driver && (
                  <Link aria-label="События рейсов" to="/app/driver/cab/alerts">
                    <Bell size={20} />
                  </Link>
                )}
                {account}
              </div>
            )}
          </>
        ) : (
          <Navigation
            links={links}
            account={
              <>
                {!!u.id && (
                  <Link
                    to="/app/notices"
                    className="feed-entry"
                    aria-label={
                      "Лента поездок" +
                      (unread ? ", непрочитанных " + unread : "")
                    }
                  >
                    <Bell size={20} />
                    {!!unread && <small>{unread > 99 ? "99+" : unread}</small>}
                  </Link>
                )}
                {account}
              </>
            }
          />
        )}
      </SiteHeader>
      {!admin && modes.length > 1 && <ModeBar modes={modes} active={active} />}
    </>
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
  new Date(s).toLocaleDateString("ru", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
export const localDate = (s: Data, delay = 0) =>
  new Date(Date.parse(s.at) + delay * 60000).toLocaleDateString("ru", {
    day: "numeric",
    month: "long",
    timeZone: s.zone,
  });
export const today = (n = 0) =>
  new Date(Date.now() + n * 86400000 + 14400000).toISOString().slice(0, 10);
export const time = (s: Data, delay = 0) =>
  new Date(Date.parse(s.at) + delay * 60000).toLocaleTimeString("ru", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: s.zone,
  });
export const stamp = (s: string | number) =>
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
  onBaggage,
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
  const trunk = (
    <img
      className="bus-cap"
      src={busRear}
      width="632"
      height="209"
      alt="Багажник"
    />
  );
  return (
    <div className="center">
      <div className={list ? "seatlist" : edit ? "cabin editable" : "cabin"}>
        {!list && (
          <img
            className="bus-cap"
            src={busFront}
            width="632"
            height="418"
            alt="Вперёд · Дверь справа"
          />
        )}
        {bus.rows.map((r: number[], i: number) => (
          <div className="seatrow" key={i} data-columns={r.length}>
            {r.map((n, j) => chair(n, j, r))}
          </div>
        ))}
        {list ? (
          <small>
            Задний ряд · {bus.rows.at(-1).filter((n: number) => n > 0).length}{" "}
            {
              ["мест", "место", "места", "места", "места", "мест", "мест"][
                bus.rows.at(-1).filter((n: number) => n > 0).length
              ]
            }
          </small>
        ) : onBaggage ? (
          <button
            type="button"
            className="bus-trunk"
            aria-haspopup="dialog"
            onClick={onBaggage}
          >
            {trunk}
          </button>
        ) : (
          trunk
        )}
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
export function Login({ checkout = false }: { checkout?: boolean }) {
  const [phone, setPhone] = useState(
      checkout ? "+7 (000) 000-00-00" : "+70000000000",
    ),
    [code, setCode] = useState(""),
    [pin, setPin] = useState(""),
    [ch, setCh] = useState<Data>();
  const a = useAction();
  const [showPin, setShowPin] = useState(!checkout);
  const knownStaff = demoPeople.some(
    (_, i) => i > 0 && phone.replace(/\D/g, "") === "7000000000" + i,
  );
  function changePhone() {
    setCh(undefined);
    setCode("");
    setPin("");
    setShowPin(!checkout);
    a.clearError();
  }
  return (
    <form
      className={checkout ? "panel stack booking-login" : "entry-block"}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ch) a.run("auth/challenges", { phone, device }, setCh, "");
        else
          a.run("auth/verify", { id: ch.id, code, pin, device }, () => {}, "");
      }}
    >
      <h2>{ch ? "Подтвердите номер" : "Вход по телефону"}</h2>
      {checkout ? (
        ch ? (
          <div className="row login-phone">
            <b>{phone}</b>
            <button
              type="button"
              className="plain"
              disabled={a.busy}
              onClick={changePhone}
            >
              Изменить номер
            </button>
          </div>
        ) : (
          <p>После входа держим места 5 минут.</p>
        )
      ) : (
        <p>
          {ch ? phone : "Выберите демоаккаунт или введите вымышленный номер."}
        </p>
      )}
      {!ch ? (
        <>
          {!checkout && (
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
          )}
          <Field
            label="Телефон"
            value={phone}
            on={setPhone}
            type="tel"
            autoComplete="off"
            disabled={a.busy}
            required
          />
          <button disabled={a.busy}>
            Получить код {checkout && <ArrowRight size={18} />}
          </button>
          {checkout && (
            <small className="simulator-note">
              Демо-код появится здесь, без СМС.
            </small>
          )}
        </>
      ) : (
        <>
          {checkout ? (
            <div className="demo-code row">
              <div>
                <small>Код в симуляторе</small>
                <strong>{ch.demo}</strong>
              </div>
              <button
                type="button"
                className="plain"
                disabled={a.busy || code === ch.demo}
                onClick={() => {
                  setCode(ch.demo);
                  a.clearError();
                }}
              >
                {code === ch.demo ? "Вставлено" : "Вставить"}
              </button>
            </div>
          ) : (
            <b className="entry-code">Код в симуляторе · {ch.demo}</b>
          )}
          <Field
            label={checkout ? "Код подтверждения" : "Код из СМС"}
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            maxLength={6}
            autoFocus
            value={code}
            on={(value: string) => {
              setCode(value);
              if (checkout && a.error) a.clearError();
            }}
          />
          {(showPin || knownStaff) && (
            <Field
              label={
                phone.replace(/\D/g, "") === "70000000005"
                  ? "PIN администратора"
                  : "PIN сотрудника, если есть"
              }
              type="password"
              inputMode="numeric"
              value={pin}
              on={setPin}
            />
          )}
          <button disabled={a.busy}>
            {checkout ? "Войти и продолжить" : "Войти"}
          </button>
          {checkout &&
            !showPin &&
            !knownStaff &&
            code === ch.demo &&
            a.error.includes("PIN") && (
              <button
                type="button"
                className="plain"
                onClick={() => setShowPin(true)}
              >
                Ввести PIN сотрудника
              </button>
            )}
          {!checkout && (
            <div className="entry-login-actions">
              <button
                type="button"
                className="plain"
                disabled={a.busy || code === ch.demo}
                onClick={() => {
                  setCode(ch.demo);
                  a.clearError();
                }}
              >
                Вставить код
              </button>
              <button
                type="button"
                disabled={a.busy}
                className="plain"
                onClick={changePhone}
              >
                Изменить номер
              </button>
            </div>
          )}
        </>
      )}
      {checkout && ch && a.error.includes("PIN") && code !== ch.demo ? (
        <Feedback error="Неверный код. Проверьте цифры и попробуйте ещё раз." />
      ) : (
        a.feedback
      )}
    </form>
  );
}
export function Gate({
  children,
  cached = false,
}: {
  children: ReactNode;
  cached?: boolean;
}) {
  const { pathname } = useLocation();
  const heading =
    pathname === "/app/invite"
      ? "Приглашение"
      : pathname.startsWith("/app/driver") || pathname === "/app/become-driver"
        ? "Водителю"
        : pathname === "/app/business" || pathname.startsWith("/app/company/")
          ? "Перевозчикам"
          : pathname.startsWith("/app/orders")
            ? "Мои поездки"
            : "Войти в MARSHRUT";
  return useContext(Session).id || cached ? (
    children
  ) : (
    <Entry
      icon={LockKeyhole}
      title={heading}
      subtitle={
        pathname === "/app/invite"
          ? "Используйте номер получателя приглашения. После входа вы сможете проверить ссылку."
          : "Код появится на следующем шаге. В учебной версии СМС на телефон не приходит."
      }
    >
      <Login />
    </Entry>
  );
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
export function useLogout(stay = false) {
  const decide = useDecision();
  return async function logout() {
    const store = await db;
    const pending = (await store.getAll("local")).some(
      (x) => x.pending?.length,
    );
    if (
      !(await decide({
        title: stay ? "Сменить аккаунт?" : "Выйти из профиля?",
        message: stay
          ? "Вы выйдете из текущего профиля и сможете войти с другим номером на этой странице."
          : "Для повторного входа понадобится код из СМС.",
        detail: pending
          ? "На устройстве есть неотправленные отметки. Они останутся до повторного входа этого водителя."
          : undefined,
        accept: stay ? "Сменить аккаунт" : "Выйти",
        cancel: "Остаться",
        danger: true,
      }))
    )
      return;
    await api("auth/logout", {});
    localStorage.mrAccount = "";
    await purgeCopies("");
    sessionStorage.clear();
    if (stay) location.reload();
    else location.assign("/app");
  };
}
