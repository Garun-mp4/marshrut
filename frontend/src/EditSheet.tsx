import { useState } from "react";
import { Sheet } from "./Sheet";
import { useAction } from "./ui";
import type { Data } from "./net";

type FieldSpec = {
  key: string;
  label: string;
  value?: number | string;
  min?: number;
  max?: number;
  optional?: boolean;
  pattern?: string;
  hint?: string;
  options?: string[];
};
export function EditSheet({
  title,
  fields,
  path,
  payload,
  close,
}: {
  title: string;
  fields: FieldSpec[];
  path: string;
  payload: (values: Record<string, string>) => Data;
  close: () => void;
}) {
  const action = useAction();
  // Keep the original revision while live data refreshes behind a form.
  const [initial] = useState(() => ({ fields, payload }));
  const [error, setError] = useState("");
  const dismiss = () => {
    if (!action.busy) close();
  };
  return (
    <Sheet
      title={title}
      close={dismiss}
      animate={path.startsWith("admin/")}
      busy={action.busy}
    >
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const data = Object.fromEntries(
            initial.fields.map((f) => [
              f.key,
              String(form.get(f.key) ?? "").trim(),
            ]),
          );
          if (initial.fields.some((f) => !f.optional && !data[f.key]))
            return setError("Заполните обязательные поля");
          if (
            path === "admin/plan" &&
            !(
              +data.price.replace(",", ".") > 0 &&
              +data.price.replace(",", ".") <= 21474836.47
            )
          )
            return setError("Цена должна быть от 0,01 до 21 474 836,47 ₽");
          if (data.coords) {
            const pair = data.coords.split(",");
            if (
              pair.length !== 2 ||
              pair.some(
                (s, i) =>
                  !s.trim() ||
                  !Number.isFinite(+s) ||
                  Math.abs(+s) > (i ? 180 : 90),
              )
            )
              return setError(
                "Укажите широту и долготу через запятую, например 46.363, 48.056",
              );
          }
          setError("");
          action.run(path, initial.payload(data), close, "");
        }}
      >
        {initial.fields.map((f) => (
          <label key={f.key}>
            {f.label}
            {f.options ? (
              <select name={f.key} defaultValue={f.value}>
                {f.options.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            ) : (
              <input
                name={f.key}
                type={f.max != null ? "number" : "text"}
                required={!f.optional}
                min={f.min ?? 0}
                max={f.max}
                pattern={f.pattern}
                defaultValue={f.value}
                maxLength={500}
                inputMode={
                  f.max != null
                    ? "numeric"
                    : f.key === "price"
                      ? "decimal"
                      : undefined
                }
              />
            )}
            {f.hint && <small>{f.hint}</small>}
          </label>
        ))}
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        {action.feedback}
        <button disabled={action.busy}>Продолжить</button>
      </form>
    </Sheet>
  );
}
