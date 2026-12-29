import { useEffect, useId, useRef, useState } from "react";
import { Eye, EyeOff, Check, Minus, Dices, Copy } from "lucide-react";
import { Button } from "./controls";
import { Field } from "./forms";
import { generate, rules, strong } from "./password";
import "./passwords.css";

type Props = {
  value: string;
  on: (s: string) => void;
  disabled?: boolean;
  error?: string;
};
export function PasswordField({
  value,
  on,
  disabled,
  error,
  name = "password",
  label = "Пароль",
  fresh = false,
  hint,
}: Props & { name?: string; label?: string; fresh?: boolean; hint?: string }) {
  const id = useId();
  const [visible, show] = useState(false);
  return (
    <div className="secret-field">
      <Field
        name={name}
        autoComplete={fresh ? "new-password" : "current-password"}
        autoCapitalize="none"
        spellCheck={false}
        required
        label={label}
        value={value}
        on={on}
        disabled={disabled}
        type={visible ? "text" : "password"}
        aria-invalid={!!error}
        aria-describedby={error ? id : hint}
      />
      <Button
        variant="plain"
        className="secret-toggle"
        aria-label={
          (visible ? "Скрыть" : "Показать") +
          " пароль" +
          (name === "repeat" ? " в повторе" : "")
        }
        aria-pressed={visible}
        onClick={() => show(!visible)}
        disabled={disabled}
      >
        {visible ? <EyeOff size={20} /> : <Eye size={20} />}
      </Button>
      {error && (
        <small id={id} role="alert">
          {error}
        </small>
      )}
    </div>
  );
}

export function PasswordMeter({
  value,
  id,
  message,
}: {
  value: string;
  id?: string;
  message?: string;
}) {
  const { checks, n, valid, predictable } = rules(value);
  const [tested, test] = useState("");
  useEffect(() => {
    let live = true;
    if (valid && n >= 15) {
      void strong(value)
        .then((ok) => {
          if (live) test(ok ? value : "");
        })
        .catch(() => {
          if (live) test("");
        });
    } else test("");
    return () => {
      live = false;
    };
  }, [value, valid, n]);
  const level = !n ? 0 : !valid ? 1 : tested === value ? 3 : 2;
  const text = [
    "Надёжность пароля",
    "Слабый",
    "Средняя надёжность",
    "Надёжный",
  ][level];
  return (
    <div className="password-meter" data-level={level} id={id}>
      <div className="meter-track" aria-hidden>
        <div />
      </div>
      <small role="status">
        <b>{text}</b>
        {level === 1 &&
          (predictable
            ? " · Слишком простой"
            : n > 256
              ? " · Слишком длинный"
              : " · Проверьте условия")}
      </small>
      <ul>
        {checks.map(([ok, label]) => (
          <li key={label} className={ok ? "met" : ""}>
            {ok ? (
              <Check size={16} aria-label="Выполнено" />
            ) : (
              <Minus size={16} aria-label="Осталось" />
            )}
            {label}
          </li>
        ))}
      </ul>
      <small role={message ? "status" : undefined}>
        {message ||
          "Совет · от 15 символов, без повторов и простых последовательностей."}
      </small>
    </div>
  );
}

export function NewPassword({
  value,
  on,
  repeat,
  confirm,
  disabled,
  error,
  mismatch,
}: Props & {
  repeat: string;
  confirm: (v: string) => void;
  mismatch?: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [working, setWorking] = useState(false);
  const [message, say] = useState("");
  async function fill() {
    setWorking(true);
    try {
      const v = await generate();
      on(v);
      confirm(v);
      say("Пароль создан. Сохраните его в менеджере паролей.");
    } catch {
      say("Не удалось создать пароль. Повторите или введите его вручную.");
    } finally {
      setWorking(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      say("Пароль скопирован. Сохраните его в надёжном месте.");
    } catch {
      const input = root.current?.querySelector("input");
      input?.focus();
      input?.select();
      say(
        "Копирование запрещено. Покажите пароль и скопируйте выделенный текст вручную.",
      );
    }
  }
  return (
    <div ref={root} className="new-password stack">
      <PasswordField
        value={value}
        on={(v) => {
          on(v);
          say("");
        }}
        disabled={disabled || working}
        label="Новый пароль"
        fresh
        hint={id}
        error={error}
      />
      <PasswordMeter value={value} id={id} message={message} />
      <div className="password-actions">
        <Button
          variant="soft"
          pending={working}
          disabled={disabled}
          onClick={fill}
        >
          <Dices size={18} aria-hidden />
          Сгенерировать надёжный пароль
        </Button>
        <Button
          variant="soft"
          aria-label="Скопировать пароль"
          title="Скопировать пароль"
          disabled={disabled || !value || working}
          onClick={copy}
        >
          <Copy size={18} />
        </Button>
      </div>
      <PasswordField
        name="repeat"
        fresh
        label="Повторите пароль"
        value={repeat}
        on={confirm}
        disabled={disabled || working}
        error={mismatch}
      />
    </div>
  );
}
