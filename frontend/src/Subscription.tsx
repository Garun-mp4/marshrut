import { useState } from "react";
import { Button, Field, Feedback, Panel, rub, stamp, today } from "./design";
import { api, type Data } from "./net";
import { useAction } from "./ui";
import { Compare, functions, type Rate, type Feature } from "./Tariffs";
import { money, pricePattern } from "./TariffEditor";

const key = (s: Data) => ({
  carrier: s.carrier,
  revision: s.revision,
  generation: s.generation,
});
const open = (x: Data) =>
  !x.paid && !x.cancelled && (!x.expires || Date.parse(x.expires) > Date.now());
export function invoiceState(x: Data) {
  return x.paid ? "paid" : open(x) ? "pending" : "closed";
}
const roles = {
  trial: "Пробный период",
  ready: "Подготовка",
  paid: "Подписка",
  grant: "Бесплатный доступ",
  legacy: "Текущие условия",
};
function Summary({ s }: { s: Data }) {
  return (
    <div className="rate-details">
      <b>
        {roles[s.kind as keyof typeof roles]}
        {s.plan && " · " + s.plan.name}
      </b>
      {s.kind !== "ready" && (
        <span>
          Слотов · {s.slots}
          {s.until &&
            " · " + (s.active ? "до " : "срок истёк ") + stamp(s.until)}
        </span>
      )}
      {s.active && s.kind === "paid" && (
        <small>Текущая стоимость за 30 дней · {rub(s.rate)}</small>
      )}
      {s.next && (
        <span>
          С {stamp(s.next.start)} · {s.next.plan.name} · слотов {s.next.slots} ·
          до {stamp(s.next.end)}
        </span>
      )}
      {s.archive && (
        <span>
          Архивный тариф ·{" "}
          {s.archive === "renew" ? "продление доступно" : "продление закрыто"}
        </span>
      )}
      <span>
        Баланс подписки · <b>{rub(s.balance)}</b>
        {!!s.discount &&
          " · скидка " +
            s.discount +
            "%" +
            (s.discountEnd ? " до " + s.discountEnd : "")}
      </span>
    </div>
  );
}
function quoteText(q: Data) {
  return [
    q.plan.name + " · слотов " + q.slots,
    "За 30 дней · " +
      rub(q.gross) +
      (q.percent ? " · со скидкой " + q.percent + "% " + rub(q.rate) : ""),
    q.action === "change"
      ? "Сразу после подтверждения до " +
        stamp(q.end) +
        " · перерасчёт за " +
        (q.seconds / 86400).toLocaleString("ru", { maximumFractionDigits: 2 }) +
        " дн."
      : q.start
        ? "С " + stamp(q.start) + " до " + stamp(q.end)
        : "30 дней с подтверждения оплаты",
    q.lost?.length
      ? "Станут недоступны · " +
        q.lost.map((x: Feature) => functions[x]).join(", ")
      : "",
    q.credit ? "На баланс · +" + rub(q.credit) : "",
    q.reserve ? "С баланса · " + rub(q.reserve) : "",
    "К оплате · " + rub(q.due),
    "Остаток на балансе · " + rub(q.balance + q.credit - q.reserve),
  ]
    .filter(Boolean)
    .join("\n");
}
function useCheckout(s: Data, admin = false) {
  const [loading, set] = useState(false),
    [error, fail] = useState("");
  const a = useAction();
  async function checkout(
    p: Rate,
    n: number,
    when: string,
    reason = "",
    intent = "auto",
  ) {
    if (loading || a.busy) return;
    set(true);
    fail("");
    const args = { ...key(s), plan: p.id, slots: n, when, intent };
    try {
      const q = await api("subscription/quote", args);
      await a.run(
        admin ? "admin/invoice" : "company/invoice",
        {
          ...args,
          token: q.token,
          reason,
          description: quoteText(q),
          total: q.due,
        },
        undefined,
        q.due ? "Счёт выставлен" : "Переход подтверждён",
      );
    } catch (e: any) {
      fail(e.message);
    } finally {
      set(false);
    }
  }
  return {
    checkout,
    busy: loading || a.busy,
    feedback: (
      <>
        <Feedback error={error} />
        {a.feedback}
      </>
    ),
  };
}
function Timing({
  s,
  when,
  set,
}: {
  s: Data;
  when: string;
  set: (v: string) => void;
}) {
  if (!s.active || !["trial", "grant"].includes(s.kind) || s.next) return null;
  return (
    <>
      <Field
        label="Начало платной подписки"
        options={[
          ["later", "После бесплатного срока"],
          ["now", "Сразу после оплаты"],
        ]}
        value={when}
        on={set}
      />
      <small>
        {when === "now"
          ? "Оставшиеся бесплатные дни завершатся при оплате."
          : "Платный срок начнётся после " + stamp(s.until) + "."}
      </small>
    </>
  );
}
export function OwnerSubscription({ d }: { d: Data }) {
  const s = d.subscription;
  const [when, set] = useState("later"),
    [more, M] = useState(s.slots + 1);
  const a = useAction(),
    order = useCheckout(s);
  const blocked = d.invoices.some(open);
  const trial = d.plans.find((p: Rate) => p.id === s.trial?.plan);
  const canBuy =
    s.active &&
    s.until &&
    ["paid", "legacy"].includes(s.kind) &&
    s.slots < s.plan?.limit;
  const plans: Rate[] =
    s.archive === "renew" && s.plan && s.kind !== "trial"
      ? [{ ...(s.renewal || s.plan), archive: "" }, ...d.plans]
      : d.plans;
  return (
    <>
      <Panel className="rate-trial">
        <Summary s={s} />
        {s.trial?.days > 0 && trial && (
          <>
            <b>Бесплатно · {s.trial.days} дн.</b>
            <small>
              {trial.name} · слотов {s.trial.slots} · один раз на компанию
            </small>
            <Button
              disabled={blocked || a.busy}
              onClick={() =>
                a.run(
                  "company/trial",
                  {
                    ...key(s),
                    description:
                      trial.name +
                      " · " +
                      s.trial.days +
                      " дн. · слотов " +
                      s.trial.slots,
                  },
                  undefined,
                  "Пробный период начался",
                )
              }
            >
              Начать пробный период
            </Button>
          </>
        )}
        {a.feedback}
        {blocked ? (
          <p>
            Есть открытый счёт. Оплатите или отмените его в разделе «Счета».
          </p>
        ) : (
          <>
            <Timing s={s} when={when} set={set} />
            {canBuy && (
              <details>
                <summary>Докупить слоты до {stamp(s.until)}</summary>
                <div className="stack">
                  <Field
                    label="Всего слотов до продления"
                    type="number"
                    min={s.slots + 1}
                    max={s.plan.limit}
                    value={more || ""}
                    on={M}
                  />
                  <Button
                    disabled={
                      order.busy || more <= s.slots || more > s.plan.limit
                    }
                    onClick={() => order.checkout(s.plan, more, when)}
                  >
                    Рассчитать доплату
                  </Button>
                </div>
              </details>
            )}
          </>
        )}
      </Panel>
      {order.feedback}
      {!s.next && (
        <Compare
          plans={plans}
          featured={d.featured}
          slots={s.slots}
          discountFor={(p) => {
            const immediate =
              s.active &&
              s.kind === "paid" &&
              p.id !== s.plan?.id &&
              p.level > s.plan?.level &&
              p.limit >= s.slots;
            return immediate ? s.discount : s.renewalDiscount;
          }}
          action={(p, n) => (
            <Button
              variant={
                p.id === d.featured || plans.length === 1 ? "primary" : "soft"
              }
              disabled={blocked || order.busy}
              onClick={() => order.checkout(p, n, when, "", "renew")}
            >
              {s.plan?.id === p.id && s.kind === "paid"
                ? "Продлить тариф"
                : "Выбрать тариф"}
            </Button>
          )}
        />
      )}
    </>
  );
}
export function BillActions({
  x,
  admin = false,
}: {
  x: Data;
  admin?: boolean;
}) {
  const a = useAction();
  const state = invoiceState(x),
    q = x.detail;
  return (
    <>
      {q?.reconciled && <small>Платёж зачислен на баланс после сверки</small>}
      {q?.appliedStart && (
        <small>
          Период с {stamp(q.appliedStart)} до {stamp(q.appliedEnd)}
        </small>
      )}
      {q?.plan && (
        <details className="rate-details">
          <summary>{q.plan.name} · расчёт</summary>
          <p className="rate-summary">{quoteText(q)}</p>
        </details>
      )}
      {state === "pending" && (
        <>
          {x.expires ? (
            <small>Оплатить до {stamp(x.expires)}</small>
          ) : (
            <small>Требуется сверка прежних условий</small>
          )}
          {(admin || q?.plan) && (
            <Button
              variant="plain"
              disabled={a.busy}
              onClick={() =>
                a.run(
                  (admin ? "admin" : "company") + "/void",
                  { id: x.id },
                  undefined,
                  "Счёт отменён",
                )
              }
            >
              Отменить счёт
            </Button>
          )}
        </>
      )}
      {state === "closed" && (
        <small>
          Счёт отменён или срок оплаты истёк. Если платёж внесён, нужна сверка.
        </small>
      )}
      {admin && !x.paid && (state === "closed" || (q && !q.plan)) && (
        <Button
          variant="plain"
          disabled={a.busy}
          onClick={() =>
            a.run(
              "admin/pay",
              { id: x.id, amount: x.price, reconcile: true },
              undefined,
              "Платёж зачислен на баланс",
            )
          }
        >
          Сверить поступление
        </Button>
      )}
      {a.feedback}
    </>
  );
}
export function ManageSubscription({ x, plans }: { x: Data; plans: Rate[] }) {
  const s = x.subscription;
  const a = useAction(),
    order = useCheckout(s, true);
  const [action, A] = useState("invoice"),
    [id, I] = useState(s.plan?.id || plans[0]?.id),
    [slots, N] = useState(s.slots),
    [days, D] = useState(30),
    [percent, P] = useState(s.discount),
    [end, E] = useState(s.discountEnd || ""),
    [sum, S] = useState(""),
    [reason, R] = useState(""),
    [when, W] = useState("later");
  const p = plans.find((p) => p.id === id) || plans[0];
  const types: Record<string, string> = {
    invoice: "Назначить платный тариф",
    grant: "Дать бесплатный доступ",
    extend: "Продлить бесплатно",
    slots: "Изменить слоты",
    discount: "Установить скидку",
    balance: "Пополнить баланс",
    debit: "Списать с баланса",
  };
  const select = ["invoice", "grant"].includes(action);
  const busy = a.busy || order.busy;
  return (
    <details className="panel">
      <summary>Управление подпиской</summary>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (action === "invoice")
            return void order.checkout(p, slots, when, reason);
          const amount = money(sum) * (action === "debit" ? -1 : 1);
          const value =
            action === "discount"
              ? percent + "%" + (end ? " до " + end : " бессрочно")
              : action === "slots"
                ? "слотов " + slots
                : action === "grant"
                  ? p.name +
                    " · слотов " +
                    slots +
                    " · " +
                    days +
                    " дн. с сегодняшнего дня"
                  : action === "extend"
                    ? days + " дн."
                    : rub(amount);
          void a.run("admin/adjust", {
            ...key(s),
            action: action === "debit" ? "balance" : action,
            plan: p.id,
            slots,
            days,
            percent,
            end,
            amount,
            reason,
            description:
              x.name +
              " · " +
              types[action] +
              " · " +
              value +
              (action === "grant" && s.active
                ? "\nТекущие условия будут заменены сразу, без компенсации за оставшиеся дни."
                : "") +
              "\nБаланс подписки · " +
              rub(s.balance) +
              (["balance", "debit"].includes(action)
                ? " → " + rub(s.balance + amount)
                : "") +
              "\n" +
              reason,
          });
        }}
      >
        <Summary s={s} />
        <Field
          label="Действие"
          value={action}
          options={Object.entries(types)}
          on={A}
        />
        {select && (
          <Field
            label="Тариф"
            options={plans.map((p) => [p.id, p.name])}
            value={p.id}
            on={I}
          />
        )}
        {(select || action === "slots") && (
          <Field
            label="Количество слотов"
            type="number"
            min={action === "grant" ? Math.max(1, p.included) : 1}
            max={select ? p.limit : s.plan?.limit || 100}
            required
            value={slots || ""}
            on={N}
          />
        )}
        {action === "invoice" && <Timing s={s} when={when} set={W} />}
        {["grant", "extend"].includes(action) && (
          <Field
            label="Количество дней"
            type="number"
            min={1}
            max={36500}
            required
            value={days || ""}
            on={D}
          />
        )}
        {action === "discount" && (
          <>
            <Field
              label="Скидка, %"
              type="number"
              min={0}
              max={100}
              required
              value={percent}
              on={P}
            />
            <Field
              label="До даты включительно (необязательно)"
              type="date"
              min={today()}
              value={end}
              on={E}
            />
          </>
        )}
        {["balance", "debit"].includes(action) && (
          <Field
            label="Сумма, ₽"
            value={sum}
            inputMode="decimal"
            pattern={pricePattern}
            required
            on={S}
          />
        )}
        <Field
          label="Причина изменения"
          required
          maxLength={500}
          value={reason}
          on={R}
        />
        <Button type="submit" disabled={busy || !reason.trim()}>
          Проверить изменения
        </Button>
        {a.feedback}
        {order.feedback}
      </form>
    </details>
  );
}
