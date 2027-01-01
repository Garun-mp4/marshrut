import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Check, KeyRound, Laptop, LogOut, MailCheck } from "lucide-react";
import {
  Button,
  Entry,
  Field,
  NewPassword,
  PasswordField,
  Feedback,
  Panel,
  Title,
  useDecision,
} from "./design";
import { rules } from "./design/password";
import { api, type Data } from "./net";
import { phoneLabel } from "./profileTools";
import { Session, useLogout } from "./ui";
import "./access.css";

const titles = {
  login: "Вход по почте",
  register: "Регистрация",
  forgot: "Восстановление доступа",
  confirm: "Подтверждение почты",
  password: "Смена пароля",
  email: "Смена почты",
  contact: "Телефон для связи",
};
type Mode = keyof typeof titles;
type Letter = { purpose: string; token: string };
const captions = {
  login: "Войти",
  register: "Зарегистрироваться",
  forgot: "Получить письмо",
  confirm: "Подтвердить и войти",
  password: "Сменить пароль",
  email: "Отправить письмо",
  contact: "Сохранить телефон",
};

function destination(c: Data) {
  if (/^\/app\/trip\/\d+$/.test(c.path) && c.items?.length) {
    return {
      to:
        c.path +
        "?" +
        new URLSearchParams({
          pair: c.pair,
          count: String(c.count || 1),
          ...(/^[a-f0-9]{32}$/.test(c.linked) ? { linked: c.linked } : {}),
        }),
      state: { booking: "checkout", resume: c },
      label: "Продолжить бронирование",
    };
  }
  if (c.path === "/app/invite" && /^[a-f0-9]{32}$/.test(c.invite))
    return { to: "/app/invite#" + c.invite, label: "Открыть приглашение" };
  if (
    /^\/app\/(orders(\/[a-f0-9]+)?|business|become-driver|invite)$/.test(c.path)
  )
    return { to: c.path, label: "Продолжить" };
  return { to: "/app/profile" };
}

export function RegistrationSuccess({ context }: { context: Data }) {
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  const next = destination(context);
  return (
    <main className="registration-success">
      <Panel aria-labelledby="registered-title">
        <div className="registered-mark" aria-hidden="true">
          <Check size={46} strokeWidth={3} />
        </div>
        <h1 ref={title} tabIndex={-1} id="registered-title">
          Аккаунт успешно создан
        </h1>
        <p>Почта подтверждена. Вы вошли в MARSHRUT.</p>
        <div className="registered-links">
          {next.label && (
            <Link className="btn" to={next.to} state={next.state} replace>
              {next.label}
            </Link>
          )}
          <Link
            className={next.label ? "registered-profile" : "btn"}
            to="/app/profile"
            replace
          >
            Перейти в профиль
          </Link>
        </div>
      </Panel>
    </main>
  );
}

function AccessForm({
  initial,
  context,
  letter,
  checkout = false,
  exit,
  onLogin,
}: {
  initial: Mode;
  context?: Data;
  letter?: Letter;
  checkout?: boolean;
  exit?: (notice: string) => void;
  onLogin?: () => void;
}) {
  const nav = useNavigate(),
    loc = useLocation(),
    client = useQueryClient();
  const u = useContext(Session);
  const [mode, select] = useState<Mode>(
    initial === "login" && ["register", "forgot"].includes(loc.state?.authMode)
      ? loc.state.authMode
      : initial,
  );
  useEffect(() => {
    if (initial !== "login") return;
    const next = ["register", "forgot"].includes(loc.state?.authMode)
      ? loc.state.authMode
      : "login";
    if (mode !== next) resetFields(next);
  }, [loc.state, initial]);
  const [name, setName] = useState(""),
    [email, setEmail] = useState(""),
    [phone, setPhone] = useState(u.phone || "");
  const [password, setPassword] = useState(""),
    [repeat, confirm] = useState(""),
    [current, setCurrent] = useState("");
  const [busy, wait] = useState(false),
    lock = useRef(false);
  const [error, fail] = useState(""),
    [errors, mark] = useState<Record<string, string>>({}),
    [sent, notify] = useState(false);
  const [ticket, setTicket] = useState("");
  const [code, setCode] = useState("");
  const [grant, setGrant] = useState("");
  const purpose = mode === "forgot" ? "reset" : mode;
  const [exhausted, exhaust] = useState(false);
  const [seconds, count] = useState(0);
  const [expired, invalidate] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const fresh = !!grant || ["register", "password", "confirm"].includes(mode);
  const withEmail =
    !grant && ["register", "login", "forgot", "email"].includes(mode);
  const personal = ["email", "password", "contact"].includes(mode);
  const title =
    grant || mode === "confirm" ? "Задайте новый пароль" : titles[mode];
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => count(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (!sent && (!first.current || personal)) heading.current?.focus();
    first.current = false;
  }, [mode, sent]);
  function switchTo(next: Mode) {
    if (
      initial === "login" &&
      next === "login" &&
      loc.state?.authMode &&
      history.state?.idx
    ) {
      nav(-1);
      return;
    }
    if (initial === "login" && mode !== next)
      nav(
        { pathname: loc.pathname, search: loc.search, hash: loc.hash },
        { replace: next === "login", state: { ...loc.state, authMode: next } },
      );
    resetFields(next);
  }
  function resetFields(next: Mode) {
    select(next);
    fail("");
    mark({});
    notify(false);
    setTicket("");
    setCode("");
    setGrant("");
    invalidate(false);
    exhaust(false);
    setPassword("");
    confirm("");
    setCurrent("");
  }
  async function submit(
    e?: FormEvent<HTMLFormElement>,
    resend = false,
    digits?: string,
  ) {
    e?.preventDefault();
    if (lock.current) return;
    const values = e
      ? (Object.fromEntries(new FormData(e.currentTarget)) as Record<
          string,
          string
        >)
      : { email };
    if (values.email !== undefined) setEmail(values.email);
    if (values.name !== undefined) setName(values.name);
    if (!resend && !digits) {
      const problems: Record<string, string> = {};
      if (mode === "register" && !/\p{L}/u.test(values.name))
        problems.name = "Укажите имя";
      if (withEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))
        problems.email = "Проверьте адрес почты";
      if (fresh && !rules(values.password).valid)
        problems.password = "Выберите пароль с учётом всех условий";
      if (fresh && values.password !== values.repeat)
        problems.repeat = "Пароли не совпадают";
      mark(problems);
      fail("");
      const key = Object.keys(problems)[0];
      if (key) {
        (e?.currentTarget.elements.namedItem(key) as HTMLInputElement)?.focus();
        return;
      }
    }
    lock.current = true;
    wait(true);
    fail("");
    try {
      const op = digits || grant ? "confirm" : resend ? "resend" : mode;
      const data: Data = { ...values };
      if (mode === "confirm") Object.assign(data, letter);
      if (resend || digits)
        Object.assign(data, { token: ticket, purpose, code: digits });
      if (grant) Object.assign(data, { token: grant, purpose: "reset" });
      if (op === "register" || op === "forgot")
        data.context = context || {
          path: loc.pathname,
          invite: loc.hash.slice(1),
        };
      const result = await api("auth/" + op, data);
      if (result.resetToken) {
        setGrant(result.resetToken);
        setCode("");
        setTicket("");
        notify(false);
        return;
      }
      if (result.retryAfter) {
        setTicket(result.token);
        setCode("");
        invalidate(false);
        exhaust(false);
        setEmail(values.email.trim().toLowerCase());
        notify(true);
        count(result.retryAfter);
        setPassword("");
        confirm("");
        setCurrent("");
        return;
      }
      if (mode === "login") onLogin?.();
      await client.cancelQueries({ queryKey: ["me"] });
      if (op === "confirm" && mode === "register" && result.id) {
        // Navigate before the signed-in checkout unmounts the guest form.
        nav("/app/registered", {
          replace: true,
          state: { registered: result.id, resume: result.context || {} },
        });
        return;
      }
      await client.invalidateQueries({ queryKey: ["me"] });
      if (op === "confirm") {
        const c = result.context || {};
        if (!digits && fresh) {
          nav("/app/profile", {
            replace: true,
            state: {
              accessNotice: "Пароль сохранён. Войдите с новым паролем.",
              resume: c,
            },
          });
        } else if (mode === "email") {
          exit?.("Новая почта подтверждена.");
          nav("/app/security", {
            replace: true,
            state: { accessNotice: "Новая почта подтверждена." },
          });
        }
      } else if (mode === "login" && loc.state?.resume) {
        const next = destination(loc.state.resume);
        nav(next.to, { replace: true, state: next.state });
      } else if (mode === "password" || mode === "contact")
        exit?.(
          mode === "password"
            ? "Пароль изменён. Другие сеансы завершены."
            : "Телефон сохранён.",
        );
    } catch (ex: any) {
      if (digits) setCode("");
      if (ex.code === "ATTEMPTS") exhaust(true);
      if (ex.code === "EXPIRED") invalidate(true);
      if (ex.code === "EMAIL") mark({ email: ex.message });
      fail(
        ex.status
          ? ex.message
          : "Нет ответа. Проверьте сеть и повторите попытку.",
      );
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const box =
    "stack auth-form " +
    (checkout ? "panel booking-login" : personal ? "" : "entry-block");
  if (sent)
    return (
      <div className={box}>
        <MailCheck size={30} aria-hidden />
        <h2 ref={heading} tabIndex={-1}>
          Проверьте почту
        </h2>
        <p role="status">
          Отправили письмо на <b>{email}</b>.{" "}
          {mode === "forgot"
            ? "Если адрес подтверждён, в письме будет код для смены пароля."
            : mode === "email"
              ? "До подтверждения работает прежний адрес."
              : "Если у вас уже есть аккаунт, войдите или восстановите пароль."}
        </p>
        <Field
          label="Код из письма"
          className="mail-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          readOnly={busy}
          disabled={expired || exhausted}
          placeholder="000000"
          value={code}
          aria-describedby="code-help"
          aria-invalid={!!error}
          on={(value: string) => {
            if (lock.current) return;
            const next = value.replace(/[^0-9]/g, "").slice(0, 6);
            fail("");
            setCode(next);
            if (next.length === 6) void submit(undefined, false, next);
          }}
        />
        <small id="code-help">
          Введите или вставьте 6 цифр. Код действует 10 минут и проверяется
          автоматически.
        </small>
        {busy && code.length === 6 && <p role="status">Проверяем код…</p>}
        <Feedback error={error} />
        <Button
          variant="soft"
          pending={busy && code.length !== 6}
          disabled={busy || seconds > 0 || expired}
          onClick={() => submit(undefined, true)}
        >
          {seconds
            ? "Отправить снова через " + seconds + " с"
            : "Отправить код ещё раз"}
        </Button>
        <Button variant="plain" disabled={busy} onClick={() => switchTo(mode)}>
          {expired ? "Начать заново" : "Исправить адрес"}
        </Button>
        {personal ? (
          <Button variant="plain" disabled={busy} onClick={() => exit?.("")}>
            Назад
          </Button>
        ) : (
          <Button variant="plain" onClick={() => switchTo("login")}>
            Вернуться ко входу
          </Button>
        )}
      </div>
    );
  return (
    <form
      className={box}
      onSubmit={submit}
      onInput={() => {
        if (error) fail("");
        if (Object.keys(errors).length) mark({});
      }}
    >
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {mode === "login" && <Feedback notice={loc.state?.accessNotice} />}
      {checkout && <small>До входа места остаются в продаже.</small>}
      {mode === "forgot" && !grant && (
        <p>Укажите почту, с которой вы входите в MARSHRUT.</p>
      )}
      {mode === "register" && (
        <>
          <Field
            label="Имя"
            name="name"
            value={name}
            on={setName}
            autoComplete="name"
            required
            maxLength={70}
            disabled={busy}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? "name-error" : undefined}
          />
          {errors.name && (
            <small id="name-error" role="alert">
              {errors.name}
            </small>
          )}
        </>
      )}
      {withEmail && (
        <>
          <Field
            label={mode === "email" ? "Новая почта" : "Электронная почта"}
            name="email"
            type="email"
            autoComplete={mode === "email" ? "email" : "username"}
            autoCapitalize="none"
            spellCheck={false}
            maxLength={254}
            required
            value={email}
            on={setEmail}
            disabled={busy}
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "mail-error" : undefined}
          />
          {errors.email && (
            <small id="mail-error" role="alert">
              {errors.email}
            </small>
          )}
        </>
      )}
      {mode === "contact" && (
        <>
          <Field
            type="tel"
            name="phone"
            autoComplete="tel"
            placeholder="+7 900 000-00-00"
            label="Телефон"
            value={phone}
            on={setPhone}
            disabled={busy}
          />
          <small>
            Нужен для связи в поездке. Для входа используется почта.
          </small>
        </>
      )}
      {personal && (
        <PasswordField
          name="current"
          label="Текущий пароль"
          value={current}
          on={setCurrent}
          disabled={busy}
        />
      )}
      {fresh ? (
        <NewPassword
          value={password}
          on={(value) => {
            setPassword(value);
            if (errors.password || errors.repeat) mark({});
            if (error) fail("");
          }}
          repeat={repeat}
          confirm={confirm}
          disabled={busy}
          error={errors.password}
          mismatch={errors.repeat}
        />
      ) : (
        !personal &&
        mode !== "forgot" && (
          <PasswordField value={password} on={setPassword} disabled={busy} />
        )
      )}
      {mode === "login" && (
        <Button
          className="forgot"
          variant="plain"
          disabled={busy}
          onClick={() => switchTo("forgot")}
        >
          Забыли пароль?
        </Button>
      )}
      {mode === "password" && (
        <small>После смены пароля другие сеансы завершатся.</small>
      )}
      <Feedback error={error} />
      {expired && grant && (
        <Button onClick={() => resetFields("forgot")}>
          Запросить новый код
        </Button>
      )}
      {!expired && (
        <Button type="submit" pending={busy}>
          {busy
            ? "Подождите…"
            : (mode === "confirm" || grant) && fresh
              ? "Сохранить пароль"
              : captions[mode]}
        </Button>
      )}
      {personal ? (
        <Button variant="plain" disabled={busy} onClick={() => exit?.("")}>
          Назад
        </Button>
      ) : mode === "confirm" ? (
        <Link to="/app/profile">
          {expired ? "Запросить новое письмо через вход" : "К профилю"}
        </Link>
      ) : (
        <Button
          variant="plain"
          disabled={busy}
          onClick={() => switchTo(mode === "login" ? "register" : "login")}
        >
          {mode === "login" ? "Создать аккаунт" : "Вернуться ко входу"}
        </Button>
      )}
    </form>
  );
}

export function Login(props: {
  checkout?: boolean;
  context?: Data;
  onLogin?: () => void;
}) {
  return <AccessForm initial="login" {...props} />;
}

export function AccessLink() {
  const [letter] = useState(() => {
    const [purpose, token] = location.hash.slice(1).split("/");
    return purpose === "activate" && /^[\w-]{43}$/.test(token || "")
      ? { purpose, token }
      : undefined;
  });
  useLayoutEffect(() => {
    history.replaceState(history.state, "", location.pathname);
  }, []);
  return (
    <Entry
      title="Доступ к аккаунту"
      icon={KeyRound}
      subtitle="Никому не передавайте ссылку из письма. Она действует один раз."
    >
      {letter ? (
        <AccessForm initial="confirm" letter={letter} />
      ) : (
        <Panel>
          <Feedback error="Откройте ссылку из последнего письма или запросите новую." />
          <Link to="/app/profile">К профилю</Link>
        </Panel>
      )}
    </Entry>
  );
}

export function Security() {
  const u = useContext(Session),
    loc = useLocation(),
    decide = useDecision(),
    logout = useLogout();
  const [mode, select] = useState<"email" | "password" | "contact">();
  const [notice, say] = useState(loc.state?.accessNotice || "");
  const [sessionFeedback, setSessionFeedback] = useState<{
    notice?: string;
    error?: string;
  }>({});
  const [busy, wait] = useState<"here" | "others">();
  const trigger = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (!mode && !busy) trigger.current?.focus();
  }, [mode, busy]);
  async function finish(target: "here" | "others", button: HTMLButtonElement) {
    if (busy) return;
    if (
      target === "others" &&
      !(await decide({
        title: "Выйти на других устройствах?",
        message:
          "Здесь вы останетесь в аккаунте. На остальных устройствах потребуется войти заново.",
        accept: "Выйти на других устройствах",
        cancel: "Отмена",
        danger: true,
      }))
    )
      return;
    trigger.current = button;
    wait(target);
    setSessionFeedback({});
    say("");
    try {
      if (target === "here") await logout();
      else {
        await api("auth/sessions", {});
        setSessionFeedback({
          notice: "Все остальные сеансы завершены. Вы остались в аккаунте.",
        });
      }
    } catch {
      setSessionFeedback({
        error: "Не удалось выйти. Проверьте сеть и повторите попытку.",
      });
    } finally {
      wait(undefined);
    }
  }
  const email = (
    <div className="security-email">
      <span>{u.email || "Не указана"}</span>
      {u.email && u.verified && (
        <span
          className="security-verified"
          role="img"
          aria-label="Почта подтверждена"
          title="Почта подтверждена"
        >
          <Check size={12} strokeWidth={3} aria-hidden />
        </span>
      )}
      {u.email && !u.verified && <small>Почта не подтверждена</small>}
    </div>
  );
  const settings = [
    {
      key: "email",
      label: "Почта",
      action: "Изменить почту",
      value: email,
    },
    {
      key: "password",
      label: "Пароль",
      action: "Изменить пароль",
      value: <span aria-hidden>••••••••</span>,
    },
    {
      key: "contact",
      label: "Телефон",
      action: u.phone ? "Изменить телефон" : "Добавить телефон",
      value: u.phone ? phoneLabel(u.phone) : "Не указан",
    },
  ] as const;
  return (
    <div className="narrow security">
      <Title back="/app/profile">Безопасность</Title>
      {mode && (
        <Panel>
          {email}
          <AccessForm
            key={mode}
            initial={mode}
            exit={(message) => {
              select(undefined);
              say(message);
            }}
          />
        </Panel>
      )}
      <div hidden={!!mode}>
        <Feedback notice={notice} />
        <Panel className="security-list" aria-label="Данные аккаунта">
          {settings.map(({ key, label, value, action }) => (
            <div className="security-row" key={key}>
              <span className="security-label">{label}</span>
              <div className="security-value">{value}</div>
              <Button
                variant="soft"
                aria-label={action}
                disabled={!!busy}
                onClick={(event) => {
                  trigger.current = event.currentTarget;
                  select(key);
                  setSessionFeedback({});
                  say("");
                }}
              >
                {key === "contact" && !u.phone ? "Добавить" : "Изменить"}
              </Button>
            </div>
          ))}
        </Panel>
        <h2 id="sessions-title">Сеансы</h2>
        <Feedback {...sessionFeedback} />
        <Panel className="security-list" aria-labelledby="sessions-title">
          <Button
            variant="plain"
            disabled={!!busy}
            pending={busy === "others"}
            onClick={(event) => finish("others", event.currentTarget)}
          >
            <Laptop size={30} strokeWidth={1.6} aria-hidden />
            {busy === "others"
              ? "Завершаем другие сеансы…"
              : "Выйти на других устройствах"}
          </Button>
          <Button
            variant="plain"
            disabled={!!busy}
            pending={busy === "here"}
            onClick={(event) => finish("here", event.currentTarget)}
          >
            <LogOut size={28} strokeWidth={1.6} aria-hidden />
            {busy === "here" ? "Выходим…" : "Выйти на этом устройстве"}
          </Button>
        </Panel>
      </div>
    </div>
  );
}
