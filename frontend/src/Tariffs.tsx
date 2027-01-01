import { useState, type ReactNode } from "react";
import { Check, Star } from "lucide-react";
import { Field, rub } from "./design";
import "./tariffs.css";

export const functions = {
  schedule: "Регулярные рейсы",
  stats: "Показатели компании",
  dispatch: "Приглашение диспетчеров",
  owner: "Дополнительные владельцы",
};
export type Feature = keyof typeof functions;
export type Rate = {
  id: string;
  name: string;
  description: string;
  level: number;
  limit: number;
  included: number;
  base: number;
  extra: number;
  features: Feature[];
  archive: "" | "renew" | "stop";
  mode: "new" | "renew" | "date";
  start: string;
  version: number;
};
export type Storefront = {
  plans: Rate[];
  featured: string;
  trial: { plan: string; days: number; slots: number };
};
export type Catalogue = {
  published: Storefront;
  draft: Storefront | null;
  revision: number;
  generation: number;
};
export function amount(p: Rate, n: number, pct = 0) {
  return Math.round(
    ((p.base + Math.max(0, n - p.included) * p.extra) * (100 - pct)) / 100,
  );
}
export function RateCard({
  p,
  hot,
  n,
  pct = 0,
  tools,
  children,
}: {
  p: Rate;
  hot: boolean;
  n?: number;
  pct?: number;
  tools?: ReactNode;
  children?: ReactNode;
}) {
  const valid = n !== undefined && Number.isInteger(n) && n >= 1 && n <= 100;
  const count = valid ? Math.max(n, p.included) : p.included;
  return (
    <article className={"rate-card" + (hot ? " rate-hot" : "")}>
      {tools}
      <div className="rate-tag">
        {hot ? (
          <>
            <Star size={15} fill="currentColor" aria-hidden /> Самый популярный
          </>
        ) : tools ? (
          "Уровень " + p.level
        ) : null}
      </div>
      <h3>{p.name}</h3>
      {p.description && <p>{p.description}</p>}
      <div>
        <strong className="rate-price">
          {valid && count > p.limit
            ? "Недоступен"
            : rub(valid ? amount(p, count, pct) : p.base || p.extra)}
        </strong>
        <small>
          {!valid && !p.included ? "за слот · " : ""}за 30 дней
          {valid && pct > 0 && count <= p.limit ? " · скидка " + pct + "%" : ""}
        </small>
      </div>
      <div className="rate-facts">
        {(p.included > 0 || valid) && (
          <span>
            {p.included
              ? "Включено слотов · " + p.included
              : "За слот · " + rub(p.extra)}
          </span>
        )}
        {p.included > 0 && p.limit > p.included && (
          <span>Доп. слот · {rub(p.extra)}</span>
        )}
        <span>Максимум слотов · {p.limit}</span>
        {valid && count <= p.limit && (
          <small>
            Доступно слотов · {count}
            {count > p.included && p.included > 0
              ? " (" +
                rub(p.base) +
                " + " +
                (count - p.included) +
                " × " +
                rub(p.extra) +
                ")"
              : ""}
          </small>
        )}
        {valid && count > p.limit && (
          <small>Уменьшите число машин или выберите другой тариф.</small>
        )}
      </div>
      <div className="rate-perks">
        {p.features.map((f) => (
          <small key={f}>
            <Check size={16} aria-hidden />
            {functions[f]}
          </small>
        ))}
        {!p.features.length && <small>Базовые возможности</small>}
      </div>
      {children}
    </article>
  );
}
export function Compare({
  plans,
  featured,
  slots = 1,
  pct = 0,
  action,
  discountFor,
}: {
  plans: Rate[];
  featured: string;
  slots?: number;
  pct?: number;
  discountFor?: (p: Rate) => number;
  action?: (p: Rate, n: number) => ReactNode;
}) {
  const [n, set] = useState(slots);
  return (
    <section className="tariffs stack">
      <div className="rate-row">
        <h3>Сравнить тарифы</h3>
        <Field
          label="Одновременно на линии"
          type="number"
          min={1}
          max={100}
          value={n || ""}
          on={set}
        />
      </div>
      <small>
        Один слот позволяет выпустить на линию один автомобиль. Укажите от 1 до
        100 машин.
      </small>
      <div className="rate-grid">
        {plans
          .filter((p) => !p.archive)
          .map((p) => (
            <RateCard
              key={p.id}
              p={p}
              n={n}
              pct={discountFor?.(p) ?? pct}
              hot={featured === p.id}
            >
              {Number.isInteger(n) && n > 0 && n <= p.limit && action?.(p, n)}
            </RateCard>
          ))}
      </div>
    </section>
  );
}
