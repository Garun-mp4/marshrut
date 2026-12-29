import { Entry } from "./Entry";
import { ModeBar, modeFor, modesFor } from "./Modes";
import { useDecision } from "./Decision";
import { decisionFor, type ActionContext } from "./decisions";
import {
  createContext,
  useContext,
  useState,
  useRef,
  type ReactNode,
} from "react";
import { Link, useLocation } from "react-router-dom";
import { Feedback, Field } from "./design/forms";
import { Navigation, SiteHeader } from "./design/shell";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ArrowRight, LockKeyhole, Bell, CircleUserRound } from "lucide-react";
import { api, db, device, purgeCopies, requestId, type Data } from "./net";

// Preserve existing imports while screens migrate to the design library.
export { Feedback, Field, Tick, Wait } from "./design/forms";
export { Brand, SiteHeader, Navigation, Title } from "./design/shell";
export { Cabin } from "./design/Cabin";
export { date, localDate, rub, stamp, time, today } from "./design/format";

export const Session = createContext<Data>({});
export function useData(key: string, interval = 0, keepPage = false) {
  const q = useQuery<Data>({
    queryKey: [key],
    queryFn: ({ signal }) => api(key, undefined, undefined, signal),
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
    [retry, setRetry] = useState<() => void>(),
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
    setRetry(undefined);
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
      // Only the new session is needed to continue login. In particular, a
      // slow badge or a seat poll must not consume the passenger's hold.
      if (path === "auth/verify")
        await client.invalidateQueries({ queryKey: ["me"] });
      else if (path === "holds" || path === "orders")
        void client.invalidateQueries({
          predicate: (q) =>
            /^(trips|orders|notices|waitlist|me)([/?]|$)/.test(
              String(q.queryKey[0]),
            ),
          refetchType: path === "holds" ? "none" : "active",
        });
      else if (path !== "auth/challenges") await client.invalidateQueries();
      done?.(x);
      setNotice(msg);
    } catch (e: any) {
      if (e.status === 409 && !path.startsWith("auth/"))
        await client.invalidateQueries();
      if (
        (!e.status || e.status >= 500) &&
        (path === "holds" || path === "orders")
      ) {
        // Reuse both the original payload and key, even if a poll has
        // already marked our seat as occupied or advanced the trip revision.
        setRetry(() => () => run(path, data, done, msg));
      }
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
    retry,
    clearError: () => {
      setRetry(undefined);
      setError("");
    },
    feedback: <Feedback error={error} notice={busy ? "Сохраняем…" : notice} />,
  };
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
              disabled={a.busy}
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
