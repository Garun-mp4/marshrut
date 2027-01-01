import { Panel, Choices } from "./design/controls";
import { Wallet } from "lucide-react";
import { Empty } from "./Entry";
import { readDraft, writeDraft } from "./drafts";
import { useState, useContext, useEffect } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { db, device, sync, type Data } from "./net";
import { Wait, Session, useData, useAction, rub, Field, stamp } from "./ui";
import { pennies, queuedMoney } from "./features";
import { Sheet } from "./Sheet";

const labels: Data = {
  open: "Идёт смена",
  review: "На сверке",
  closed: "Закрыта",
  paid: "Принято",
  void: "Отмена отметки",
  refund: "Возвращено",
};
const delta = (n: number) =>
  n
    ? (n < 0 ? "Недостача −" : "Излишек +") + rub(Math.abs(n))
    : "Суммы совпадают";
const formatDay = (s: string) =>
  new Date(s).toLocaleDateString("ru", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Astrakhan",
  });
const day = (s: string) =>
  new Date(s).toLocaleDateString("sv-SE", { timeZone: "Europe/Astrakhan" });
const serviceDate = (day: string) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("ru", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
const input = (n: number) => String(n / 100).replace(".", ",");

// A bookmark may omit the company. Never silently substitute another
// company for an explicit one, even when the driver has only one role.
export function DriverShifts() {
  const user = useContext(Session);
  const [params] = useSearchParams();
  const id = params.get("carrier");
  const roles: Data[] = (user.roles || []).filter(
    (r: Data) => r.role === "driver",
  );
  if (id && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)))
    return <Shifts key={id} />;
  const url = (role: Data) => "/app/shifts?carrier=" + role.carrier_id;
  if (id === null && roles.length === 1)
    return <Navigate replace to={url(roles[0])} />;
  return (
    <Empty
      icon={Wallet}
      title={roles.length ? "Выберите компанию" : "Смены водителя"}
    >
      {roles.map((r) => (
        <Link key={r.carrier_id} className="btn soft" to={url(r)}>
          {r.carrier__name}
        </Link>
      ))}
      {!roles.length && (
        <p>
          {user.id
            ? "Проверьте роль водителя в профиле."
            : "Откройте сохранённую ссылку на смену или подключитесь к сети."}
        </p>
      )}
      <Link to="/app/profile">Мой профиль</Link>
    </Empty>
  );
}

export function Shifts({
  company,
  driverCarrier,
}: {
  company?: number;
  driverCarrier?: number;
}) {
  const u = useContext(Session),
    [params] = useSearchParams();
  const carrier = company || driverCarrier || Number(params.get("carrier")),
    owner = u.id || Number(localStorage.mrAccount);
  const key = "shifts?carrier=" + carrier + (company ? "" : "&mine=1");
  const q = useData(u.id ? key : "", 8000);
  const [sending, send] = useState(false),
    [error, fail] = useState("");
  const [copy, setCopy] = useState<Data>();
  const [cacheError, setCacheError] = useState(false);
  const [selected, select] = useState(0),
    [date, setDate] = useState(""),
    [name, setName] = useState(""),
    [state, setState] = useState("");
  const storage = "settlement:" + owner + ":" + carrier;
  const queue = useQuery({
    enabled: !company && !!owner,
    queryKey: ["queue", owner, carrier],
    networkMode: "always",
    refetchInterval: 2000,
    queryFn: async () => {
      const store = await db;
      const mine = (await store.getAll("local")).filter(
        (m) => m.driver === owner && (!m.company || m.company === carrier),
      );
      const items = mine.filter((m) => m.pending?.length);
      const local = mine.filter(
        (m) =>
          m.company === carrier && m.people && Date.now() - m.saved < 43200000,
      );
      return { items, local, ...queuedMoney(items) };
    },
  });
  useEffect(() => {
    if (!owner || company) return;
    if ([401, 403].includes((q.error as any)?.status)) {
      writeDraft(storage, null);
      setCopy(undefined);
      return;
    }
    if (q.data?.user === owner && !q.isError) {
      const value = { at: q.dataUpdatedAt, ...q.data };
      setCacheError(!writeDraft(storage, value));
      setCopy(value);
      return;
    }
    const saved = readDraft<Data>(storage);
    setCopy(Array.isArray(saved?.items) ? saved! : undefined);
  }, [q.data, q.dataUpdatedAt, q.error, q.isError, storage, company, owner]);
  const [connected, connect] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => connect(navigator.onLine);
    window.addEventListener("offline", update);
    window.addEventListener("online", update);
    return () => {
      window.removeEventListener("offline", update);
      window.removeEventListener("online", update);
    };
  }, []);
  const denied = [401, 403].includes((q.error as any)?.status);
  const offline = !connected || !q.data || q.isError || q.isPaused;
  const data =
    !denied && q.data?.user === owner
      ? q.data
      : !company &&
          !denied &&
          copy?.user === owner &&
          Date.now() - copy!.at < 43200000
        ? copy
        : undefined;
  const list: Data[] = data?.items || [],
    journal = queue.data;
  const current = list.find((x) => x.id === selected);
  const visible = list.filter(
    (x) =>
      (!date || day(x.started) === date) &&
      (!state || x.status === state) &&
      (!name ||
        [x.driver, ...x.current.trips.map((t: Data) => t.id + " " + t.route)]
          .join(" ")
          .toLowerCase()
          .includes(name.toLowerCase())),
  );
  const back = () => {
    select(0);
    window.scrollTo(0, 0);
  };
  return (
    <div className="narrow stack service">
      {!company && !driverCarrier && (
        <Link to={"/app/driver?carrier=" + carrier}>‹ Панель водителя</Link>
      )}
      <div className="row">
        <h1>{company ? "Смены" : driverCarrier ? "Финансы" : "Моя смена"}</h1>
        {current && (
          <button className="plain" onClick={back}>
            Все смены
          </button>
        )}
      </div>
      {u.finances?.some((c: Data) => c.id === carrier) && (
        <Link className="btn soft" to={"/app/finance?carrier=" + carrier}>
          Финансы
        </Link>
      )}
      {driverCarrier && !current && <p>Оплаты, возвраты и отчёты по сменам</p>}
      {cacheError && !company && !denied && (
        <small role="alert">
          Не удалось сохранить копию смены на устройстве. Для повторного
          открытия понадобится сеть.
        </small>
      )}
      {offline && !denied && !company && (
        <p className="note" role="status">
          Предварительные данные{" "}
          {data && " · " + stamp(data.at || q.dataUpdatedAt)}. Для сверки
          подключитесь к сети.
        </p>
      )}
      {!company && !denied && journal && journal.count > 0 && (
        <Panel>
          <strong>В очереди · {journal.count}</strong>
          <span>Изменение суммы на устройстве · {rub(journal.delta)}</span>
          <small>
            Часть отметок уже могла дойти до сервера. Откройте ведомость для
            синхронизации.
          </small>
          {navigator.onLine && (
            <button
              disabled={sending}
              onClick={async () => {
                send(true);
                fail("");
                try {
                  for (const m of journal.items)
                    await sync(m.id || m.pending[0].trip);
                  await queue.refetch();
                  await q.refetch();
                } catch {
                  fail("Откройте ведомость и сверьте неотправленные действия.");
                } finally {
                  send(false);
                }
              }}
            >
              Синхронизировать
            </button>
          )}
          {error && <p role="alert">{error}</p>}
          {journal.items.map((m: Data, i: number) => (
            <Link key={i} to={"/app/driver/" + (m.id || m.pending[0].trip)}>
              Ведомость № {m.id || m.pending[0].trip}
            </Link>
          ))}
        </Panel>
      )}
      {!company && offline && journal && !denied && (
        <>
          {!journal.count && (
            <small>
              Очередь на этом устройстве пуста. Для проверки других устройств
              нужна связь.
            </small>
          )}
          {journal.local
            .filter((m) => m.pending?.length || !data)
            .map((m) => (
              <div className="panel stack" key={m.id}>
                <b>
                  По ведомости № {m.id} ·{" "}
                  {rub(
                    m.people
                      .filter((p: Data) => p.paid && !p.online)
                      .reduce(
                        (v: number, p: Data) => v + p.fare - (p.refunded || 0),
                        queuedMoney([m]).delta,
                      ),
                  )}
                </b>
                <small>
                  С учётом очереди. Последняя загрузка · {stamp(m.saved)}
                </small>
              </div>
            ))}
        </>
      )}
      {!data ? (
        !u.id && !connected ? (
          <p>
            Для загрузки полной смены вернитесь в сеть и войдите под своим
            номером.
          </p>
        ) : (
          <Wait q={q} />
        )
      ) : current ? (
        <Shift
          key={owner + ":" + current.id}
          s={current}
          manager={!!company}
          locked={offline || (!company && (!journal || !!journal.count))}
          user={owner}
        />
      ) : (
        <>
          {company && (
            <div className="panel stack">
              <Field
                type="date"
                label="Дата начала"
                value={date}
                on={setDate}
              />
              <Field
                label="Водитель, номер рейса или маршрут"
                value={name}
                on={setName}
              />
              <Field
                label="Состояние"
                value={state}
                on={setState}
                options={[
                  ["", "Все смены"],
                  ["open", "Идёт смена"],
                  ["review", "На сверке"],
                  ["closed", "Закрыта"],
                ]}
              />
            </div>
          )}
          {!visible.length && (
            <Empty
              icon={Wallet}
              title={company ? "Смен по этим условиям нет" : "Смен пока нет"}
            >
              <p>
                {company
                  ? "Измените дату или выберите другой статус."
                  : "Смена откроется при первой подтверждённой отметке в ведомости."}
              </p>
              {!company && (
                <Link
                  className="btn soft"
                  to={
                    "/app/driver/cab/trips" +
                    (carrier ? "?carrier=" + carrier : "")
                  }
                >
                  К рейсам
                </Link>
              )}
            </Empty>
          )}
          {visible.map((s) => (
            <button
              className="panel feed-item"
              key={s.id}
              onClick={() => {
                select(s.id);
                window.scrollTo(0, 0);
              }}
            >
              <small>
                {formatDay(s.started)} · № {s.id} · {labels[s.status]}
              </small>
              <h3>
                {s.driver} ·{" "}
                {rub((s.closed ? s.report.current : s.current).net)}
              </h3>
              <span>
                Рейсы № {s.current.trips.map((t: Data) => t.id).join(", ")}
              </span>
              {Object.values<number>(s.report.delta || {}).map((x, i) =>
                x ? <b key={i}>{delta(x)}</b> : null,
              )}
              <strong>Открыть смену ›</strong>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
function Shift({ s, manager, locked, user }: any) {
  const storage = "cash:" + user + ":" + s.id;
  const [draft, save] = useState<Data>(
    () =>
      readDraft<Data>(storage, "localStorage") ||
      Object.fromEntries(
        Object.entries<number>(s.report.facts || {}).map(([k, v]) => [
          k,
          input(v),
        ]),
      ),
  );
  const [draftError, setDraftError] = useState(false);
  const [selection, show] = useState<{
      method?: string;
      trip?: number;
      assignment?: number;
    }>(),
    [reason, note] = useState("");
  const a = useAction({
    beforeWrite: async () => {
      if (!navigator.onLine) return "Сверка доступна только онлайн";
      if (
        !manager &&
        (await (await db).getAll("local")).some(
          (m) =>
            m.driver === user &&
            m.pending?.length &&
            (!m.company || m.company === s.carrier),
        )
      )
        return "Перед закрытием отправьте очередь из ведомости.";
    },
  });
  const current = s.current,
    report = s.report,
    closed = !!s.closed;
  const detail = selection?.method
    ? {
        lines: current.trips.flatMap((t: Data) =>
          t.lines
            .filter((l: Data) =>
              l.moves.some((m: Data) => m.method === selection.method),
            )
            .map((l: Data) => ({ ...l, context: t })),
        ),
      }
    : current.trips.find(
        (t: Data) =>
          t.id === selection?.trip && t.assignment === selection?.assignment,
      );
  const money: Data = current.money;
  const facts = Object.fromEntries(
    Object.keys(money).map((k) => [k, pennies(draft[k])]),
  );
  const missing = Object.values(facts).includes(undefined);
  const unfinished = current.trips.some((t: Data) => !t.ended);
  const trouble =
    current.pending ||
    current.dispute ||
    current.unpaid ||
    current.trips.some(
      (t: Data) => t.handover || t.conflicts.length || !t.sameDevice,
    ) ||
    Object.keys(money).some((k) => facts[k] !== money[k].net);
  const action = manager ? "approve" : trouble ? "submit" : "close";
  const canEdit = !locked && (manager || s.status === "open");
  const title =
    action === "approve"
      ? "Завершить сверку"
      : action === "submit"
        ? "Передать диспетчеру"
        : "Закрыть смену";
  const breakdown = (x: Data) =>
    Object.keys(x.money).map((m) => (
      <div key={m} className="balance">
        <b>
          {m} · {rub(x.money[m].net)}
        </b>
        <small>
          Принято {rub(x.money[m].received)} · Возвращено{" "}
          {rub(x.money[m].returned)}
        </small>
      </div>
    ));
  return (
    <>
      <h2>
        {s.driver} · № {s.id}
      </h2>
      <small>
        {labels[s.status]} · с {stamp(s.started)}
      </small>
      {!closed &&
        !manager &&
        current.trips.some((t: Data) => t.handover || !t.sameDevice) && (
          <p className="alert">
            Есть передача рейса или другое устройство. Сверьте очередь с
            диспетчером перед закрытием.
          </p>
        )}
      {closed && (
        <Panel>
          <h3>При закрытии · {rub(report.current.net)}</h3>
          {breakdown(report.current)}
          <small>
            {stamp(s.closed)} · Сотрудник № {s.by}
          </small>
          <details>
            <summary>Зафиксированный состав</summary>
            {report.current.trips.map((t: Data) => (
              <div key={t.assignment + "-" + t.id}>
                <b>
                  № {t.id} · {t.route}
                </b>
                {t.lines.map((l: Data) => (
                  <p key={l.id}>
                    № {l.seat} · {l.route} · {l.method} {rub(l.balance)}
                  </p>
                ))}
              </div>
            ))}
          </details>
        </Panel>
      )}
      {report.at && (
        <div className="panel stack">
          <h3>{closed ? "Результат сверки" : "Передано на сверку"}</h3>
          {Object.keys(report.facts).map((k) => (
            <div key={k}>
              {k} · факт {rub(report.facts[k])}
              <small>{delta(report.delta[k])}</small>
            </div>
          ))}
          <p>{report.reason}</p>
          {report.previous?.reason && (
            <small>
              При передаче · {report.previous.reason} ·{" "}
              {Object.keys(report.previous.delta)
                .map((k) => k + " " + delta(report.previous.delta[k]))
                .join(", ")}
            </small>
          )}
        </div>
      )}
      <Panel>
        {!closed &&
          !missing &&
          Object.keys(money).some((k) => facts[k] !== money[k].net) && (
            <div className="alert">
              {Object.keys(money)
                .filter((k) => facts[k] !== money[k].net)
                .map((k) => (
                  <p key={k}>
                    {k} · {delta(facts[k]! - money[k].net)}
                  </p>
                ))}
            </div>
          )}
        <h3>
          {closed ? "С учётом корректировок" : "К сверке"} · {rub(current.net)}
        </h3>
        {!!current.pending && (
          <p className="alert">Ожидает возврата {rub(current.pending)}</p>
        )}
        {!!current.unpaid && (
          <p className="alert">Не оплачено {rub(current.unpaid)}</p>
        )}
        {!!current.dispute && (
          <p className="alert">Спорно {rub(current.dispute)}</p>
        )}
        {Object.keys(money).map((k) => (
          <div className="balance" key={k}>
            <button className="plain" onClick={() => show({ method: k })}>
              {k} · {rub(money[k].net)} ›
            </button>
            <small>
              Принято {rub(money[k].received)} · Возвращено{" "}
              {rub(money[k].returned)}
            </small>
            {!closed && (manager || s.status === "open") && (
              <>
                <Field
                  label={"Факт, ₽ · " + k}
                  inputMode="decimal"
                  value={draft[k]}
                  on={(v: string) => {
                    const x = { ...draft, [k]: v };
                    save(x);
                    setDraftError(!writeDraft(storage, x, "localStorage"));
                  }}
                />
                <small>
                  {facts[k] === undefined
                    ? "Укажите сумму, включая ноль"
                    : delta(facts[k]! - money[k].net)}
                </small>
              </>
            )}
          </div>
        ))}
        {draftError && (
          <p role="alert">
            Суммы доступны только на этом экране. Не закрывайте страницу до
            сверки.
          </p>
        )}
        <small>
          Сверьте кассу и отчёт терминала вручную. Начислено за посадки ·{" "}
          {rub(current.charged)}
        </small>
        {unfinished ? (
          <p>Сначала завершите или передайте рейсы ниже.</p>
        ) : (
          !closed &&
          (manager || s.status === "open") && (
            <>
              {action !== "close" && (
                <Field
                  label={
                    manager
                      ? "Итог проверки и ответственный"
                      : "Что нужно сверить"
                  }
                  value={reason}
                  on={note}
                />
              )}
              {locked ? (
                <p>Для записи нужны связь и синхронизация.</p>
              ) : (
                !missing &&
                (action === "close" || reason.trim()) && (
                  <button
                    disabled={a.busy}
                    onClick={() =>
                      a.run(
                        "shifts",
                        {
                          action,
                          id: s.id,
                          version: s.version,
                          facts,
                          device,
                          synced: true,
                          reason,
                          summary:
                            formatDay(s.started) +
                            " · Смена № " +
                            s.id +
                            " · " +
                            s.driver +
                            " · " +
                            rub(current.net) +
                            "\n" +
                            Object.keys(money)
                              .map(
                                (k) =>
                                  k +
                                  " · ожидается " +
                                  rub(money[k].net) +
                                  ", факт " +
                                  rub(facts[k]!) +
                                  " · " +
                                  delta(facts[k]! - money[k].net),
                              )
                              .join("\n"),
                        },
                        () => {
                          writeDraft(storage, null, "localStorage");
                          setDraftError(false);
                          window.scrollTo(0, 0);
                        },
                      )
                    }
                  >
                    {title}
                  </button>
                )
              )}
            </>
          )
        )}
        {a.feedback}
      </Panel>
      {current.trips.map((t: Data) => (
        <Panel key={t.id + "-" + t.assignment}>
          <small>
            № {t.id} · {serviceDate(t.date)} ·{" "}
            {t.handover ? "Передан" : t.ended ? "Завершён" : "В работе"}
          </small>
          <h3>{t.route}</h3>
          {!!t.conflicts.length && (
            <p className="alert">
              Проверьте обращения № {t.conflicts.join(", ")}
            </p>
          )}
          {!manager && !t.ended && (
            <Link to={"/app/driver/" + t.id}>В ведомость</Link>
          )}
          <button
            className="plain"
            onClick={() => show({ trip: t.id, assignment: t.assignment })}
          >
            Операции · {rub(t.net)} ›
          </button>
          {breakdown(t)}
        </Panel>
      ))}
      {detail && (
        <Sheet
          title={
            selection?.method
              ? "Операции · " + selection.method
              : "Рейс № " + detail.id
          }
          close={() => show(undefined)}
        >
          {detail.lines.length === 0 && <p>Операций нет</p>}
          {detail.lines.map((line: Data) => (
            <Line
              key={line.id}
              line={line}
              trip={line.context || detail}
              s={s}
              edit={
                canEdit &&
                (manager ||
                  (!(line.context || detail).handover &&
                    (line.context || detail).sameDevice))
              }
              close={() => show(undefined)}
            />
          ))}
        </Sheet>
      )}
    </>
  );
}

function Line({ s, trip, line: l, edit, close }: any) {
  const [reason, note] = useState(""),
    [sum, change] = useState(input(l.balance)),
    [method, pick] = useState(trip.methods[0]);
  const a = useAction();
  const refund = pennies(sum);
  function run(action: string) {
    const amount =
      action === "refund" ? refund : action === "void" ? l.balance : l.fare;
    a.run(
      "shifts",
      {
        id: s.id,
        version: s.version,
        action,
        charge: l.id,
        chargeVersion: l.version,
        device,
        method,
        amount,
        reason,
        summary:
          formatDay(s.started) +
          " · Рейс № " +
          trip.id +
          " · " +
          l.route +
          " · № " +
          l.seat +
          "\n" +
          rub(amount) +
          " · " +
          (action === "correct"
            ? l.method + " → " + method
            : action === "collect"
              ? method
              : l.method) +
          (s.closed
            ? "\nКорректировка сохранится отдельно от закрытого отчёта."
            : ""),
      },
      close,
    );
  }
  return (
    <article className="stack balance service">
      <small>
        Рейс № {trip.id} · {serviceDate(trip.date)}
      </small>
      <b>
        Место № {l.seat} · {l.route}
      </b>
      <small>
        Заказ …{l.order.slice(-6)} ·{" "}
        {l.source === "extension"
          ? "Продление"
          : l.source === "phone"
            ? "По звонку"
            : "Сайт"}{" "}
        · {l.state} · {rub(l.fare)}
      </small>
      {l.moves.map((m: Data) => (
        <div key={m.id}>
          {labels[m.kind]} · {m.method} · {rub(m.amount)}
          <small>
            Операция № {m.id} · {m.at ? stamp(m.at) : "Время неизвестно"} ·{" "}
            {m.source} {m.author && " · № " + m.author}
          </small>
          {m.reason}
        </div>
      ))}
      {edit &&
        (l.balance > 0 ||
          (!l.moves.some((m: Data) => m.kind === "refund") &&
            !["Неявка", "Возврат"].includes(l.state))) && (
          <details>
            <summary>Исправить или вернуть деньги</summary>
            <div className="stack">
              <Field label="Причина" value={reason} on={note} />
              {reason.trim() && (
                <>
                  {l.balance > 0 && (
                    <>
                      <Field
                        inputMode="decimal"
                        label="Фактически возвращено, ₽"
                        value={sum}
                        on={change}
                      />
                      {refund && refund > 0 && refund <= l.balance ? (
                        <button className="soft" onClick={() => run("refund")}>
                          Записать возврат
                        </button>
                      ) : (
                        <small>Укажите сумму в пределах оплаты</small>
                      )}
                      {l.balance === l.fare && (
                        <button className="plain" onClick={() => run("void")}>
                          Отменить ошибочную отметку
                        </button>
                      )}
                    </>
                  )}
                  {l.state !== "Возврат" &&
                    l.state !== "Неявка" &&
                    !l.moves.some((m: Data) => m.kind === "refund") && (
                      <>
                        <Choices
                          label="Способ оплаты"
                          options={trip.methods}
                          value={method}
                          on={pick}
                        />
                        {(!l.balance || l.method !== method) && (
                          <button
                            onClick={() =>
                              run(l.balance ? "correct" : "collect")
                            }
                          >
                            {l.balance ? "Исправить способ" : "Учесть оплату"}
                          </button>
                        )}
                      </>
                    )}
                </>
              )}
              {a.feedback}
            </div>
          </details>
        )}
    </article>
  );
}
