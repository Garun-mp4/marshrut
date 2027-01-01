import { useLayoutEffect, useRef, useState } from "react";
import { Armchair, ChevronRight, CircleHelp, TicketMinus } from "lucide-react";
import { Button, Field, Panel, Sheet, Tick, rub } from "./design";
import { useAction } from "./ui";
import type { Data } from "./net";
import "./refunds.css";

const refunds: Record<string, string> = {
  review: "На рассмотрении",
  denied: "Отказано",
  superseded: "Заменён полным возвратом",
  done: "Возвращено",
  unknown: "Проверяем возврат",
  failed: "Возврат задержан, нужна сверка",
  unfunded: "Возврат задержан, ждём пополнения",
};

type Quote = {
  id: number;
  seat: number;
  fare: number;
  amount: number;
  manual: boolean;
};

function places(numbers: number[]) {
  return (numbers.length === 1 ? "Место № " : "Места № ") + numbers.join(", ");
}

export function Refunds({ o, offline }: { o: Data; offline: boolean }) {
  const [open, setOpen] = useState(false);
  const c = o.checkout;
  const quotes: Quote[] = c.quotes ?? [];
  const available = o.owner && !offline && quotes.length > 0;
  const single = quotes.length === 1 ? quotes[0] : null;
  useLayoutEffect(() => {
    if (!available) setOpen(false);
  }, [available]);
  if (!o.owner) return <small>Оформить возврат может покупатель заказа.</small>;
  if (!available && !c.refunds.length) return null;
  return (
    <>
      <Panel className="refund-panel trip-links" aria-label="Возвраты">
        {available && (
          <Button
            className="detail-link refund-open"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              setOpen(true);
            }}
          >
            <span className="driver-icon">
              <TicketMinus size={23} aria-hidden />
            </span>
            <span>
              <b>Вернуть билет</b>
              <small>
                {single
                  ? places([single.seat]) +
                    " · " +
                    (single.manual
                      ? "Через перевозчика"
                      : "К возврату " + rub(single.amount))
                  : "Выберите одно или несколько мест"}
              </small>
            </span>
            <ChevronRight size={20} aria-hidden />
          </Button>
        )}
        {c.refunds.map((r: Data) => (
          <div className="refund-history" key={r.id} role="status">
            <b>
              {refunds[r.status] || "Возврат в обработке"} · {rub(r.amount)}
            </b>
            <small>
              {r.numbers?.length ? places(r.numbers) : "Весь платёж"}
              {r.reason && " · " + r.reason}
            </small>
          </div>
        ))}
      </Panel>
      {open && available && (
        <RefundSheet
          order={o.id}
          quotes={quotes}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}

function RefundSheet({
  order,
  quotes,
  close,
}: {
  order: string;
  quotes: Quote[];
  close: () => void;
}) {
  const [ids, setIds] = useState<number[]>(() =>
    quotes.length === 1 ? [quotes[0].id] : [],
  );
  const [reason, setReason] = useState("");
  const [exception, setException] = useState(false);
  const reasonBox = useRef<HTMLDivElement>(null);
  const chosen = quotes.filter((q) => ids.includes(q.id));
  const all = chosen.length === quotes.length;
  const manual = exception || chosen.some((q) => q.manual);
  useLayoutEffect(() => {
    if (exception) reasonBox.current?.scrollIntoView({ block: "nearest" });
  }, [exception]);
  const price = chosen.reduce((sum, q) => sum + q.fare, 0);
  const amount = exception
    ? price
    : chosen.reduce((sum, q) => sum + q.amount, 0);
  const selected = chosen.map((q) => q.id);
  const payload = {
    seats: selected,
    amount,
    manual,
    exception,
    reason: manual ? reason.trim() : "",
  };
  // Polling continues while the confirmation dialog is open.
  const snapshot = JSON.stringify(chosen);
  const latest = useRef(snapshot);
  useLayoutEffect(() => {
    latest.current = snapshot;
  }, [snapshot]);
  const a = useAction({
    label: places(chosen.map((q) => q.seat)) + " · " + rub(amount),
    beforeWrite: async () =>
      latest.current !== snapshot
        ? "Условия изменились. Проверьте места и сумму ещё раз."
        : undefined,
  });
  const select = (next: number[]) => {
    setIds(next);
    a.clearError();
    if (!next.length) {
      setException(false);
      setReason("");
    }
  };
  const group = quotes.length > 1 || !chosen.length;
  const confirmed =
    chosen.length === 1
      ? "Билет на место № " + chosen[0].seat + " перестанет действовать."
      : "Выбранные билеты перестанут действовать.";
  const warning = manual
    ? "До решения перевозчика билеты сохраняют текущий статус."
    : confirmed + (!all ? " Остальные места сохранятся." : "");
  const valid = chosen.length > 0 && (!manual || !!reason.trim());
  return (
    <Sheet
      title={group ? "Возврат билетов" : "Возврат билета"}
      animate
      busy={a.busy}
      close={close}
      footer={
        <div className="refund-footer">
          {a.error ? (
            a.feedback
          ) : (
            <small>
              {!chosen.length
                ? "Выберите хотя бы одно место."
                : manual && !reason.trim()
                  ? "Укажите причину обращения."
                  : warning}
            </small>
          )}
          <Button
            className="full"
            pending={a.busy}
            disabled={!valid}
            onClick={() =>
              a.run("orders/" + order + "/refunds", payload, close, "")
            }
          >
            {a.busy
              ? "Отправляем…"
              : manual
                ? "Отправить обращение"
                : chosen.length
                  ? "Вернуть " + rub(amount)
                  : "Продолжить"}
          </Button>
        </div>
      }
    >
      <fieldset className="refund-form" disabled={a.busy}>
        {group ? (
          <>
            <div className="row refund-select">
              <b>Какие билеты вернуть?</b>
              <Button
                variant="plain"
                onClick={() => select(all ? [] : quotes.map((q) => q.id))}
              >
                {all ? "Снять выбор" : "Выбрать все"}
              </Button>
            </div>
            <div className="refund-list">
              {quotes.map((q) => (
                <Tick
                  key={q.id}
                  value={ids.includes(q.id)}
                  on={(v) =>
                    select(
                      v
                        ? [...selected, q.id]
                        : selected.filter((id) => id !== q.id),
                    )
                  }
                >
                  <span className="refund-seat">
                    <Armchair size={19} aria-hidden />
                    {places([q.seat])}
                  </span>
                  <span>
                    <b>{rub(q.fare)}</b>
                    <small>
                      {q.manual ? "Через перевозчика" : "С учётом багажа"}
                    </small>
                  </span>
                </Tick>
              ))}
            </div>
          </>
        ) : (
          <div className="row refund-single">
            <span className="refund-seat">
              <Armchair size={20} aria-hidden />
              {places([quotes[0].seat])}
            </span>
            <small>С учётом багажа</small>
          </div>
        )}
        {!!chosen.length && (
          <div className="refund-calculation">
            <div className="inset">
              <div className="row">
                <span>
                  {chosen.length === 1
                    ? "Стоимость билета"
                    : "Стоимость билетов"}
                </span>
                <b>{rub(price)}</b>
              </div>
              <div className="row">
                <span>Удержание</span>
                <b>
                  {price > amount ? "−" : ""}
                  {rub(price - amount)}
                </b>
              </div>
              <div className="row refund-total" role="status">
                <b>{manual ? "Предварительно к возврату" : "К возврату"}</b>
                <strong key={amount}>{rub(amount)}</strong>
              </div>
            </div>
            <Button
              className="refund-special"
              variant="plain"
              aria-pressed={exception}
              onClick={() => {
                setException(!exception);
                a.clearError();
              }}
            >
              <CircleHelp size={18} aria-hidden />
              {exception
                ? "Вернуться к обычному возврату"
                : "Полный возврат по особой причине"}
            </Button>
            {manual && (
              <div className="refund-reason" ref={reasonBox}>
                <small>
                  {exception
                    ? "Например, вам не предоставили место. Сотрудник проверит основание для полного возврата."
                    : "Сумму проверит перевозчик. При опоздании обратитесь в течение 3 часов, при болезни или несчастном случае — в течение 3 суток."}
                </small>
                <Field
                  label="Причина обращения"
                  value={reason}
                  maxLength={400}
                  on={setReason}
                />
              </div>
            )}
          </div>
        )}
      </fieldset>
    </Sheet>
  );
}
