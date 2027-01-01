import { useState } from "react";
import { ChartColumn, Users, UserRoundPlus, CalendarDays } from "lucide-react";
import { Button, Field, Feedback, Sheet, Switch, today } from "./design";
import { functions, type Feature, type Rate, type Storefront } from "./Tariffs";

const icons = {
  stats: ChartColumn,
  dispatch: Users,
  owner: UserRoundPlus,
  schedule: CalendarDays,
};
export const policies = {
  renew: "При следующем продлении",
  new: "Только новые подключения",
  date: "С указанной даты",
};
export const money = (v: string) =>
  Math.round(Number(v.replace(",", ".")) * 100);
export const pricePattern = "[0-9]+([.,][0-9]{1,2})?";
export function TariffEditor({
  initial,
  close,
  save,
}: {
  initial: Rate;
  close: () => void;
  save: (p: Rate) => void;
}) {
  const [p, set] = useState(initial),
    [base, B] = useState(String(p.base / 100)),
    [extra, E] = useState(String(p.extra / 100)),
    [pack, P] = useState(!!p.included),
    [error, fail] = useState("");
  const change = (patch: Partial<Rate>) => set({ ...p, ...patch });
  const fixed = pack && p.included === p.limit;
  return (
    <Sheet
      title={p.version ? "Изменить тариф" : "Создать тариф"}
      close={close}
      animate
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const price = pack ? money(base) : 0,
            slot = fixed ? 0 : money(extra);
          if (!p.name.trim()) return fail("Укажите название тарифа");
          if (
            (pack && !price) ||
            (!fixed && !slot) ||
            Math.max(price, slot) > 2147483647
          )
            return fail(
              "Цена должна быть больше нуля и не превышать 21 474 836,47 ₽",
            );
          save({
            ...p,
            name: p.name.trim(),
            base: price,
            extra: slot,
            included: pack ? p.included : 0,
          });
        }}
      >
        <Field
          label="Название тарифа"
          value={p.name}
          on={(name: string) => change({ name })}
          required
          maxLength={80}
        />
        <label>
          Описание
          <textarea
            rows={2}
            maxLength={500}
            value={p.description}
            onChange={(e) => change({ description: e.target.value })}
          />
        </label>
        <Field
          label="Уровень тарифа"
          type="number"
          min={1}
          max={999}
          required
          value={p.level || ""}
          on={(level: number) => change({ level })}
        />
        <small>
          Переход на уровень выше доступен сразу. Порядок карточек на уровень не
          влияет.
        </small>
        <h3>Цена за 30 дней</h3>
        <Field
          label="Способ расчёта"
          value={pack ? "pack" : "single"}
          options={[
            ["single", "Оплата за слот"],
            ["pack", "Пакет слотов"],
          ]}
          on={(v: string) => {
            P(v === "pack");
            if (!p.included) change({ included: 1 });
          }}
        />
        {pack && (
          <>
            <Field
              label="Цена пакета, ₽"
              value={base}
              required
              pattern={pricePattern}
              inputMode="decimal"
              on={B}
            />
            <Field
              label="Включено слотов"
              value={p.included || ""}
              type="number"
              min={1}
              max={100}
              required
              on={(included: number) => change({ included })}
            />
          </>
        )}
        <Field
          label="Максимум слотов"
          value={p.limit || ""}
          type="number"
          required
          min={pack ? p.included : 1}
          max={100}
          on={(limit: number) => change({ limit })}
        />
        {fixed ? (
          <small>Весь лимит входит в пакет. Докупка отключена.</small>
        ) : (
          <Field
            name="price"
            label={pack ? "Дополнительный слот, ₽" : "Цена за слот, ₽"}
            inputMode="decimal"
            required
            pattern={pricePattern}
            value={extra}
            on={E}
          />
        )}
        <h3>Возможности</h3>
        <small>
          Разовые рейсы, билеты, автопарк и приглашение водителей доступны всем.
        </small>
        {(Object.keys(functions) as Feature[]).map((k) => (
          <Switch
            key={k}
            icon={icons[k]}
            title={functions[k]}
            hint={p.features.includes(k) ? "Включено" : "Выключено"}
            value={p.features.includes(k)}
            on={(v) =>
              change({
                features: v
                  ? [...p.features, k]
                  : p.features.filter((x) => x !== k),
              })
            }
          />
        ))}
        {!!p.version && (
          <>
            <Field
              label="Когда менять условия"
              value={p.mode}
              options={Object.entries(policies)}
              on={(mode: Rate["mode"]) => change({ mode, start: "" })}
            />
            {p.mode === "date" && (
              <Field
                label="Дата применения"
                type="date"
                min={
                  initial.start && initial.start < today()
                    ? initial.start
                    : today()
                }
                value={p.start}
                required
                on={(start: string) => change({ start })}
              />
            )}
            <small>
              Уже оплаченные периоды и выставленные счета сохранят свои условия.
            </small>
          </>
        )}
        <Feedback error={error} />
        <Button type="submit">Сохранить в черновик</Button>
      </form>
    </Sheet>
  );
}
export function TrialEditor({
  doc,
  save,
  close,
}: {
  doc: Storefront;
  save: (t: Storefront["trial"]) => void;
  close: () => void;
}) {
  const list = doc.plans.filter((p) => !p.archive);
  const [t, set] = useState(doc.trial);
  const p = list.find((x) => x.id === t.plan);
  return (
    <Sheet title="Пробный период" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save(t);
        }}
      >
        <Field
          label="Бесплатных дней"
          type="number"
          min={0}
          required
          max={36500}
          value={t.days}
          on={(days: number) => set({ ...t, days })}
        />
        <small>
          Укажите 0, чтобы отключить пробный доступ для новых компаний.
        </small>
        {t.days > 0 && (
          <>
            <Field
              label="Пробный тариф"
              options={[
                ["", "Выберите тариф"],
                ...list.map((x) => [x.id, x.name]),
              ]}
              required
              value={p?.id || ""}
              on={(plan: string) => set({ ...t, plan })}
            />
            <Field
              label="Пробных слотов"
              type="number"
              required
              min={1}
              max={p?.limit || 100}
              value={t.slots || ""}
              on={(slots: number) => set({ ...t, slots })}
            />
            {p && <small>Максимум слотов · {p.limit}</small>}
          </>
        )}
        <Button type="submit">Сохранить в черновик</Button>
      </form>
    </Sheet>
  );
}
