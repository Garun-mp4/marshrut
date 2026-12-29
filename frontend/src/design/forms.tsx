import type { ReactNode } from "react";
import { Ban } from "lucide-react";
import { Link } from "react-router-dom";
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
export function Tick({
  value,
  on,
  children,
}: {
  value?: boolean;
  on: (value: boolean) => void;
  children: ReactNode;
}) {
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
