import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Field, Wait, Button, Panel, rub, stamp } from "./design";
import { useAction, useData } from "./ui";
import { StaffPin } from "./Workspace";
import { pennies } from "./features";
import type { Data } from "./net";

const labels: Data = {
  disputed: "Спорные суммы",
  pending: "До расчёта рейса",
  reserve: "Резерв неявок",
  available: "Доступно",
  debt: "Долг",
  outgoing: "На выводе",
  paidOut: "Выведено",
  refund: "Возврат",
  provider: "Провайдер",
  pay: "Оплата",
  payout: "Вывод",
};
const statuses: Data = {
  queued: "В очереди",
  open: "В обработке",
  waiting: "Ждём водителя",
  capture: "Проверяем оплату",
  unknown: "Нужна сверка",
  done: "Выполнено",
  denied: "Отказано",
  superseded: "Заменено",
  failed: "Не выполнено",
  reversed: "Назначен возврат",
  review: "На рассмотрении",
  unfunded: "Недостаточно резерва",
};

function Widget({ agent, on }: { agent: string; on: (v: Data) => void }) {
  const [error, set] = useState(false);
  useEffect(() => {
    let alive = true,
      instance: any;
    const fail = () => {
      if (alive) set(true);
    };
    const script = document.createElement("script");
    const load = () => {
      if (!alive) return;
      try {
        instance = new (window as any).PayoutsData({
          type: "payout",
          account_id: agent,
          success_callback: (d: Data) => {
            if (alive && d.payout_token && d.last4)
              on({ token: d.payout_token, last4: d.last4 });
            else fail();
          },
          error_callback: fail,
        });
        Promise.resolve(instance.render("payout-form")).catch(fail);
      } catch {
        fail();
      }
    };
    if ((window as any).PayoutsData) load();
    else {
      script.src = "https://yookassa.ru/payouts-data/3.1.0/widget.js";
      script.onload = load;
      script.onerror = fail;
      document.head.append(script);
    }
    return () => {
      alive = false;
      instance?.destroy?.();
      script.remove();
    };
  }, [agent]);
  return (
    <>
      <div id="payout-form" />
      {error && (
        <p role="alert">Не удалось подключить карту. Попробуйте ещё раз.</p>
      )}
    </>
  );
}

function Wallet({ data: d, carrier }: { data: Data; carrier: number }) {
  const [raw, set] = useState(""),
    [pin, input] = useState("");
  const [card, select] = useState<Data | null>(
    d.mode === "local" ? { token: "test-card", last4: "4477" } : d.saved,
  );
  const [attach, show] = useState(false);
  const a = useAction({ label: d.name });
  const amount = pennies(raw);
  return (
    <Panel>
      <h2>Доступно · {rub(d.balance.available)}</h2>
      {["pending", "reserve", "disputed", "outgoing", "paidOut", "debt"].map(
        (k) => (
          <div className="row" key={k}>
            <span>{labels[k]}</span>
            <b>{rub(d.balance[k])}</b>
          </div>
        ),
      )}
      <small>
        Выручка доступна после завершения и сверки рейса. При неявке резерв
        действует трое суток с отправления. Долг погашается из следующих
        начислений.
      </small>
      <details open={!d.hasPin}>
        <summary>
          {d.hasPin ? "Сменить рабочий PIN" : "Задать рабочий PIN для вывода"}
        </summary>
        <StaffPin c={carrier} custom={d.hasPin} />
      </details>
      {d.hasPin &&
        (d.canPay ? (
          <details>
            <summary>Вывести деньги</summary>
            <div className="stack">
              <Field
                label="Сумма, ₽"
                value={raw}
                on={(v: string) => {
                  set(v);
                  input("");
                }}
                inputMode="decimal"
              />
              {card && <b>Тестовая карта •••• {card.last4}</b>}
              {d.mode === "yookassa" &&
                (!attach ? (
                  <Button
                    variant="soft"
                    onClick={() => {
                      show(true);
                      select(null);
                      input("");
                    }}
                  >
                    Выбрать тестовую карту
                  </Button>
                ) : (
                  <Widget
                    agent={d.agent}
                    on={(v) => {
                      select(v);
                      show(false);
                    }}
                  />
                ))}
              {card && (
                <>
                  <Field
                    label="Рабочий PIN"
                    type="password"
                    autoComplete="off"
                    inputMode="numeric"
                    value={pin}
                    on={input}
                  />
                  <Button
                    pending={a.busy}
                    disabled={
                      !pin ||
                      !amount ||
                      amount < 1 ||
                      amount > d.balance.available
                    }
                    onClick={() => {
                      void a.run(
                        "finance/payouts",
                        { carrier, pin, amount, ...card },
                        () => set(""),
                        "Заявка на вывод принята",
                      );
                      input("");
                    }}
                  >
                    Вывести {amount ? rub(amount) : ""}
                  </Button>
                </>
              )}
              {a.feedback}
            </div>
          </details>
        ) : (
          <p>
            Вывод временно недоступен. Проверьте подключение тестового шлюза.
          </p>
        ))}
    </Panel>
  );
}

function Operation({ item: r, review }: { item: Data; review: boolean }) {
  const [basis, choose] = useState("");
  const a = useAction({
    label: labels[r.kind] + " · " + rub(r.amount) + " · № " + r.id,
  });
  return (
    <Panel>
      <div className="row">
        <strong>
          {labels[r.kind]} · {rub(r.amount)}
        </strong>
        <span>{statuses[r.status]}</span>
      </div>
      <small>
        {stamp(r.at)} · Перевозчик № {r.carrier}{" "}
        {r.trip && " · Рейс № " + r.trip}{" "}
        {r.last4 && " · Карта •••• " + r.last4}
      </small>
      <small>№ {r.id}</small>
      {!!r.numbers?.length && <b>Места {r.numbers.join(", ")}</b>}
      {r.reason && <p>{r.reason}</p>}
      {r.resolution && <small>Решение · {r.resolution}</small>}
      {r.status === "review" && review && (
        <>
          <small>
            {r.hours < 0
              ? "Обращение до отправления."
              : "Обращение через " +
                Math.round(r.hours * 60) +
                " мин после отправления."}
            При опоздании срок 3 часа, при болезни или несчастном случае — 3
            суток. Проверьте основание для полного возврата.
          </small>
          {!r.exception && r.hours > 3 && r.hours <= 72 && (
            <Field
              label="Проверенное основание для 75%"
              options={[
                ["choose", "Выберите основание"],
                ["illness", "Болезнь"],
                ["accident", "Несчастный случай"],
              ]}
              value={basis}
              on={choose}
            />
          )}
          <div className="row">
            {[
              ["approve", "Вернуть " + rub(r.amount)],
              ["full", "Полный возврат"],
              ["deny", "Отказать"],
            ]
              .filter(([action]) => !r.exception || action !== "approve")
              .map(([action, title]) => (
                <Button
                  variant="soft"
                  key={action}
                  disabled={
                    a.busy ||
                    (action === "approve" &&
                      (r.hours > 72 ||
                        (r.hours > 3 &&
                          !["illness", "accident"].includes(basis))))
                  }
                  onClick={() =>
                    a.run("finance/review", { id: r.id, action, basis })
                  }
                >
                  {title}
                </Button>
              ))}
          </div>
        </>
      )}
      {r.canCheck && (
        <Button
          pending={a.busy}
          onClick={() =>
            a.run("finance/recheck", {
              id: r.id,
              retry: r.status !== "unknown",
            })
          }
        >
          {r.status === "unknown" ? "Повторить сверку" : "Повторить возврат"}
        </Button>
      )}
      {a.feedback}
    </Panel>
  );
}

export function Finance() {
  const [params] = useSearchParams();
  const carrier = Number(params.get("carrier"));
  const [search, find] = useState("");
  const q = useData(
    "finance?carrier=" +
      (carrier || "") +
      "&search=" +
      encodeURIComponent(search.trim()),
    5000,
  );
  const d = q.data;
  return (
    <div className="narrow stack">
      <Link to="/app/profile">Профиль</Link>
      <h1>Финансы</h1>
      <Field
        label="Поиск по номеру операции"
        type="search"
        value={search}
        on={find}
      />
      {!d || q.isError || q.isPaused ? (
        <Wait q={q} />
      ) : (
        <>
          <b>{d.name}</b>
          <p className="note">
            Тестовый режим · {d.mode === "local" ? "Симулятор" : "ЮKassa"}.
            Только вымышленные данные и тестовые карты.
          </p>
          {d.owner && <Wallet data={d} carrier={carrier} />}
          {d.reserve != null && (
            <b>Остаток резерва площадки · {rub(d.reserve)}</b>
          )}
          <h2>Операции</h2>

          {!d.items.length && <p>Операций нет</p>}
          {d.items.map((r: Data) => (
            <Operation item={r} review={d.review} key={r.id} />
          ))}
          {!!d.journal.length && (
            <details>
              <summary>Журнал движения денег</summary>
              {d.journal.map((j: Data, i: number) => (
                <Panel key={i}>
                  <b>
                    {j.reason} · {rub(j.amount)}
                  </b>
                  <span>
                    {labels[j.debit]} → {labels[j.credit]}
                  </span>
                  <small>
                    {stamp(j.at)} · № {j.transfer_id}
                  </small>
                </Panel>
              ))}
            </details>
          )}
        </>
      )}
    </div>
  );
}
