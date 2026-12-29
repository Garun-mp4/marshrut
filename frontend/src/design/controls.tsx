import type { ComponentPropsWithoutRef, ReactNode } from "react";

type ButtonProps = ComponentPropsWithoutRef<"button"> & {
  variant?: "primary" | "soft" | "plain" | "danger";
  pending?: boolean;
};
export function Button({
  variant = "primary",
  pending = false,
  type = "button",
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  const tone = {
    primary: "",
    soft: "soft",
    plain: "plain",
    danger: "btn-danger",
  }[variant];
  return (
    <button
      {...props}
      type={type}
      disabled={pending || disabled}
      aria-busy={pending || undefined}
      className={[tone, className].filter(Boolean).join(" ") || undefined}
    >
      {children}
    </button>
  );
}

export function Panel({
  className,
  ...props
}: ComponentPropsWithoutRef<"section">) {
  return (
    <section
      {...props}
      className={["panel stack", className].filter(Boolean).join(" ")}
    />
  );
}

export function Choices({
  label,
  options,
  value,
  on,
  check = false,
}: {
  label: string;
  options: readonly string[];
  value?: string;
  on: (item: string) => void;
  check?: boolean;
}) {
  return (
    <div className="choices" role="group" aria-label={label}>
      {options.map((item) => (
        <Button
          key={item}
          variant="soft"
          aria-pressed={item === value}
          onClick={() => on(item)}
        >
          {check && item === value && "✓ "}
          {item}
        </Button>
      ))}
    </div>
  );
}

export const status: Record<string, string> = {
  pending: "На проверке",
  active: "Подтверждён",
  suspended: "Приостановлен",
  rejected: "Отклонён",
  failed: "Ошибка",
  queued: "В очереди",
  waiting: "Ждём квитанцию",
  done: "Доставлено",
  backup: "Резервный канал",
};
export function Tag({
  state,
  children,
}: {
  state: string;
  children?: ReactNode;
}) {
  return (
    <span className={"ad-tag ad-" + state}>
      {children || status[state] || state}
    </span>
  );
}
