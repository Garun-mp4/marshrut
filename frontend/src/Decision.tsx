import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation } from "react-router-dom";
import { Sheet } from "./Sheet";
import type { Decision } from "./decisions";
import "./decision.css";

type Ask = (options: Decision, signal: AbortSignal) => Promise<string | null>;
const DecisionContext = createContext<Ask | null>(null);
type Pending = { options: Decision; finish: (value: string | null) => void };

function Question({ options, finish }: Pending) {
  const [text, edit] = useState("");
  const [method, pick] = useState(options.choices?.[0]);
  const dismiss = () => finish(null);
  const phone = options.inputKey === "phone";
  const valid = phone
    ? /^7[0-9]{10}$/.test(text.replace(/[ ()-]|^\+/g, ""))
    : !!text.trim();
  return (
    <Sheet
      title={options.title}
      close={dismiss}
      footer={
        <div className="decision-actions">
          <button type="button" className="soft" onClick={dismiss}>
            {options.cancel || "Назад"}
          </button>
          <button
            type="button"
            className={"decision-accept" + (options.danger ? " danger" : "")}
            disabled={!!options.input && !valid}
            onClick={() =>
              finish(options.input ? text.trim() : method || "yes")
            }
          >
            {options.accept}
          </button>
        </div>
      }
    >
      <div className="decision-body">
        <p>{options.message}</p>
        {options.detail && <p className="decision-details">{options.detail}</p>}
        {options.choices &&
          (options.choices.length === 1 ? (
            <b>{method}</b>
          ) : (
            <div className="choices" role="group" aria-label="Способ оплаты">
              {options.choices.map((value) => (
                <button
                  key={value}
                  className="soft"
                  aria-pressed={method === value}
                  onClick={() => pick(value)}
                >
                  {method === value && "✓ "}
                  {value}
                </button>
              ))}
            </div>
          ))}
        {options.input && (
          <label>
            {options.input}
            {phone ? (
              <>
                <input
                  type="tel"
                  placeholder="+7 900 000-00-00"
                  value={text}
                  onChange={(e) => edit(e.target.value)}
                />
                <small>
                  Введите номер с +7. Попутчик сможет открыть ссылку с этим
                  номером в течение суток.
                </small>
              </>
            ) : (
              <textarea
                rows={4}
                value={text}
                onChange={(e) => edit(e.target.value)}
              />
            )}
          </label>
        )}
      </div>
    </Sheet>
  );
}

export function DecisionProvider({ children }: { children: ReactNode }) {
  const pending = useRef<Pending | null>(null);
  const [question, set] = useState<Pending | null>(null);
  const ask = useCallback<Ask>(
    (options, signal) =>
      new Promise((resolve) => {
        if (signal.aborted || pending.current) return resolve(null);
        const abort = () => finish(null);
        function finish(value: string | null) {
          if (pending.current?.finish !== finish) return;
          signal.removeEventListener("abort", abort);
          pending.current = null;
          set(null);
          resolve(value);
        }
        signal.addEventListener("abort", abort);
        pending.current = { options, finish };
        set(pending.current);
      }),
    [],
  );
  return (
    <DecisionContext.Provider value={ask}>
      {children}
      {question && <Question {...question} />}
    </DecisionContext.Provider>
  );
}

// Closing a form, replacing its owner or navigating away cancels its pending choice.
export function useDecision() {
  const ask = useContext(DecisionContext);
  const { key } = useLocation();
  const owner = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const current = new AbortController();
    owner.current = current;
    return () => current.abort();
  }, [key]);
  return (options: Decision) =>
    ask && owner.current
      ? ask(options, owner.current.signal)
      : Promise.resolve(null);
}
