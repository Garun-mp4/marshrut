import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Building2,
  MapPin,
  WalletCards,
  Star,
  MessagesSquare,
  Send,
  History,
  ChevronRight,
  ChevronDown,
  PanelsTopLeft,
  RotateCw,
  Search,
  X,
  Inbox,
  CircleAlert,
  CircleCheck,
  CirclePause,
  Clock3,
  Plus,
  ListFilter,
  BusFront,
  MessageSquare,
  ReceiptText,
  UserRound,
  Settings2,
  type LucideIcon,
} from "lucide-react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { api } from "./net";
import { useAction, Wait, rub, stamp } from "./ui";
import { Sheet } from "./Sheet";
import { EditSheet } from "./EditSheet";
import type { Data } from "./net";
import { plural } from "./profileTools";
import { eventName, eventGroup } from "./adminEvents";
import "./admin.css";

type PageProps = { d: Data; carrier?: number };
const pages = [
  { key: "carriers", title: "Перевозчики", icon: Building2, Page: Carriers },
  { key: "places", title: "Справочник", icon: MapPin, Page: Directory },
  { key: "billing", title: "Подписка", icon: WalletCards, Page: Billing },
  { key: "reviews", title: "Отзывы", icon: Star, Page: Reviews },
  { key: "cases", title: "Обращения", icon: MessagesSquare, Page: Cases },
  { key: "delivery", title: "Доставка", icon: Send, Page: Delivery },
  { key: "log", title: "Журнал", icon: History, Page: Journal },
];
const status: Record<string, string> = {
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
const slots = (n: number) => n + " " + plural(n, ["слот", "слота", "слотов"]);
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
function company(d: Data, id: number) {
  return d.names.get(id) || (id ? "Перевозчик № " + id : "Платформа");
}
function Meta({ children }: { children: ReactNode }) {
  return <div className="ad-meta">{children}</div>;
}
function Badge({
  icon: Icon,
  color = "blue",
}: {
  icon: LucideIcon;
  color?: string;
}) {
  return (
    <span className={"ad-icon ad-" + color}>
      <Icon size={20} aria-hidden />
    </span>
  );
}
export function Summary({
  items,
}: {
  items: [string, number | string, LucideIcon, string][];
}) {
  return (
    <div className="ad-stats">
      {items.map(([label, count, Icon, color]) => (
        <div key={label}>
          <Badge icon={Icon} color={color} />
          <div>
            <b>{count}</b>
            <small>{label}</small>
          </div>
        </div>
      ))}
    </div>
  );
}
export function SearchList({
  items,
  placeholder,
  search,
  filter,
  options,
  render,
  empty,
  extra,
}: {
  items: Data[];
  placeholder: string;
  search: (x: Data) => unknown[];
  filter?: (x: Data) => string;
  options?: Record<string, string>;
  render: (x: Data) => ReactNode;
  empty: string;
  extra?: ReactNode;
}) {
  const [query, type] = useState(""),
    [selected, select] = useState("");
  const normalize = (text: string) =>
    text.toLowerCase().replaceAll("ё", "е").trim();
  const words = normalize(query).split(/\s+/);
  const rows = items.filter((x) => {
    if (selected && filter?.(x) !== selected) return false;
    const line = normalize([x.id, "№" + x.id, ...search(x)].join(" "));
    return words.every((w) => line.includes(w));
  });
  return (
    <>
      <div className="ad-tools">
        <div className="ad-search">
          <Search size={19} />
          <input
            aria-label={placeholder}
            placeholder={placeholder}
            value={query}
            onChange={(e) => type(e.target.value)}
          />
          {query && (
            <button aria-label="Очистить поиск" onClick={() => type("")}>
              <X size={17} />
            </button>
          )}
        </div>
        {options && (
          <div className="ad-filter">
            <ListFilter size={17} />
            <select
              aria-label="Фильтр по разделу"
              value={selected}
              onChange={(e) => select(e.target.value)}
            >
              {Object.entries(options).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
            <ChevronDown size={16} />
          </div>
        )}
        {extra}
      </div>
      {rows.length ? (
        <div className="ad-list">
          {rows.map((x) => (
            <div className="ad-item" key={x.id}>
              {render(x)}
            </div>
          ))}
        </div>
      ) : (
        <div className="ad-empty">
          <Inbox size={29} />
          <b>{!query && !selected ? empty : "Ничего не найдено"}</b>
          {(query || selected) && (
            <button
              className="plain"
              onClick={() => {
                type("");
                select("");
              }}
            >
              Сбросить фильтры
            </button>
          )}
        </div>
      )}
    </>
  );
}
export function Admin() {
  const [params, set] = useSearchParams();
  const page = pages.find((p) => p.key === params.get("tab")) || pages[0];
  const [menu, open] = useState(false);
  const [limit, more] = useState(80);
  const path = limit === 80 ? "platform" : "platform?limit=" + limit;
  const q = useQuery<Data>({
    queryKey: [path],
    queryFn: () => api(path),
    placeholderData: keepPreviousData,
    refetchInterval: 15000,
    retry: 1,
  });
  if ([401, 403].includes((q.error as Data)?.status)) return <Wait q={q} />;
  if (!q.data) return <Wait q={q} />;
  const d: Data = {
    ...q.data,
    names: new Map(q.data.carriers.map((x: Data) => [x.id, x.name])),
  };
  const counts: Record<string, number> = {
    carriers: d.carriers.filter((x: Data) => x.state === "pending").length,
    cases: d.openCaseCount ?? d.cases.filter((x: Data) => !x.closed).length,
    billing: d.invoices.filter((x: Data) => !x.paid).length,
    reviews: d.reviews.filter((x: Data) => reviewState(x) === "pending").length,
    delivery: d.failures,
  };
  const total: Record<string, number> = {
    log: d.eventCount,
    cases: d.caseCount,
    delivery: Math.max(d.jobCount, d.receiptCount),
  };
  const nav = (
    <nav aria-label="Разделы платформы" className="ad-nav">
      {pages.map(({ key, title, icon: Icon }, i) => (
        <div key={key}>
          {(i === 0 || i === 3 || i === 5) && (
            <small>
              {i === 0
                ? "Управление"
                : i === 3
                  ? "Обратная связь"
                  : "Мониторинг"}
            </small>
          )}
          <button
            aria-label={title}
            aria-current={page.key === key ? "page" : undefined}
            onClick={() => {
              open(false);
              if (page.key !== key) {
                set({ tab: key });
                window.scrollTo(0, 0);
              }
            }}
          >
            <Icon size={20} />
            <span>{title}</span>
            {counts[key] > 0 && <b title="Требуют внимания">{counts[key]}</b>}
          </button>
        </div>
      ))}
    </nav>
  );
  return (
    <div className="admin">
      <aside>
        <div className="ad-brand">
          <PanelsTopLeft size={24} />
          <h1>Платформа</h1>
        </div>
        {nav}
        <button
          className="ad-menu"
          onClick={() => open(true)}
          aria-expanded={menu}
        >
          Разделы <ChevronDown size={16} />
        </button>
      </aside>
      {menu && (
        <Sheet title="Разделы платформы" close={() => open(false)}>
          {nav}
        </Sheet>
      )}
      <section className="ad-content">
        <header className="ad-head">
          <h2>{page.title}</h2>
          <button
            className="ad-refresh"
            aria-label="Обновить данные"
            disabled={q.isFetching}
            onClick={() => q.refetch()}
          >
            <span>
              {q.isPlaceholderData ? (
                "Загрузка…"
              ) : (
                <>
                  Обновлено в{" "}
                  {new Date(q.dataUpdatedAt).toLocaleTimeString("ru", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </>
              )}
            </span>
            <RotateCw size={17} />
          </button>
        </header>
        {(q.isError || q.isPaused) && (
          <p className="alert" role="alert">
            Нет связи. Показаны последние полученные данные.
          </p>
        )}
        <page.Page d={d} key={page.key} />
        {total[page.key] > limit && (
          <div className="ad-more">
            <small>Фильтры действуют на загруженные записи.</small>
            {limit < 1000 ? (
              <button
                disabled={q.isFetching}
                className="soft"
                onClick={() => more(Math.min(1000, limit * 2))}
              >
                Загрузить ещё
              </button>
            ) : (
              <small>Показаны первые 1 000 записей.</small>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Carriers({ d }: PageProps) {
  const rows: Data[] = [...d.carriers].sort(
    (a, b) =>
      Number(b.state === "pending") - Number(a.state === "pending") ||
      b.id - a.id,
  );
  const [id, choose] = useState(0);
  const current = rows.find((x) => x.id === id);
  const count = (state: string) => rows.filter((x) => x.state === state).length;
  return (
    <>
      <Summary
        items={[
          ["Всего", rows.length, Building2, "blue"],
          ["Активные", count("active"), CircleCheck, "green"],
          ["На проверке", count("pending"), Clock3, "amber"],
        ]}
      />
      <SearchList
        items={rows}
        placeholder="Название или номер"
        search={(x) => [x.name, status[x.state]]}
        filter={(x) => x.state}
        options={{
          "": "Все статусы",
          pending: "На проверке",
          active: "Подтверждены",
          suspended: "Приостановлены",
          rejected: "Отклонены",
        }}
        empty="Перевозчиков пока нет"
        render={(x) => (
          <button className="ad-carrier" onClick={() => choose(x.id)}>
            <span
              aria-hidden
              className={
                "ad-initial ad-" +
                ["blue", "purple", "teal", "indigo"][x.id % 4]
              }
            >
              {x.name
                .split(/[^\p{L}\p{N}]+/u)
                .filter(Boolean)
                .slice(0, 2)
                .map((w: string) => w[0])
                .join("")
                .toUpperCase()}
            </span>
            <span className="ad-name">
              <b>{x.name}</b>
              <small>
                № {x.id} · {slots(x.slots)}
              </small>
            </span>
            <Tag state={x.state} />
            <ChevronRight size={20} />
          </button>
        )}
      />
      {current && <Carrier x={current} close={() => choose(0)} />}
    </>
  );
}
function Carrier({ x, close }: { x: Data; close: () => void }) {
  const a = useAction({ label: x.name });
  const [details, show] = useState("");
  const actions: Record<string, string> = {
    active: x.state === "suspended" ? "Возобновить" : "Одобрить",
    suspended: "Приостановить",
    rejected: "Отклонить",
  };
  const allowed: Record<string, string[]> = {
    active: ["suspended", "rejected"],
    pending: ["active", "rejected"],
    suspended: ["active", "rejected"],
    rejected: ["active"],
  };
  return (
    <Sheet title="Карточка перевозчика" close={close}>
      <div className="ad-card stack">
        <h3>{x.name}</h3>
        <Meta>
          <Tag state={x.state} /> № {x.id} · {slots(x.slots)}
        </Meta>
        <small>
          Один слот позволяет выпускать на линию один автомобиль одновременно.
        </small>
        {x.until && <p>Подписка до {stamp(x.until)}</p>}
        {details ? (
          <div className="ad-inset">
            <b>Сведения из заявки</b>
            <p>{details}</p>
          </div>
        ) : (
          <button
            className="soft"
            disabled={a.busy}
            onClick={() =>
              a.run(
                "admin/inspect",
                { id: x.id },
                (r) => show(r.details || "Дополнительных сведений нет"),
                "",
              )
            }
          >
            Проверить заявку
          </button>
        )}
        {a.feedback}
        <div className="ad-rule">Изменить статус</div>
        {allowed[x.state]?.map((s) => (
          <button
            key={s}
            className={s === "rejected" ? "ad-danger" : ""}
            disabled={a.busy}
            onClick={() =>
              a.run(
                "admin/carrier",
                { id: x.id, previous: x.state, state: s },
                undefined,
                "Статус обновлён",
              )
            }
          >
            {s === "suspended" && <CirclePause size={18} />}
            {actions[s]}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
function Directory({ d }: PageProps) {
  const [add, show] = useState(false);
  const stops: Data[] = d.stops
    .map((x: Data) => ({ ...x.detail, id: x.id }))
    .sort((a: Data, b: Data) => a.city.localeCompare(b.city, "ru"));
  return (
    <>
      <SearchList
        items={stops}
        placeholder="Город, адрес, ориентир"
        search={(x) => [x.city, x.address, x.landmark, x.coords]}
        empty="Добавьте первую остановку"
        extra={
          <button onClick={() => show(true)}>
            <Plus size={18} />
            Добавить точку
          </button>
        }
        render={(x) => (
          <details className="ad-expand">
            <summary>
              <Badge icon={MapPin} color="teal" />
              <span>
                <b>{x.city}</b>
                <small>{x.address}</small>
              </span>
              <ChevronRight size={18} />
            </summary>
            <div className="ad-info">
              {x.landmark && <p>{x.landmark}</p>}
              <small>Координаты · {x.coords}</small>
              <small>Часовой пояс · {x.zone}</small>
            </div>
          </details>
        )}
      />
      {add && (
        <EditSheet
          title="Новая остановка"
          path="admin/stop"
          close={() => show(false)}
          payload={(v) => v}
          fields={[
            { key: "city", label: "Город" },
            { key: "address", label: "Адрес" },
            { key: "landmark", label: "Ориентир", optional: true },
            {
              key: "coords",
              label: "Координаты",
              hint: "Широта и долгота, например 46.363, 48.056",
            },
            {
              key: "zone",
              label: "Часовой пояс",
              options: ["Europe/Moscow", "Europe/Astrakhan"],
            },
          ]}
        />
      )}
    </>
  );
}
function Billing({ d }: PageProps) {
  const [plan, show] = useState(false);
  return (
    <>
      <div className="ad-plan">
        <div>
          <small>Текущий тариф</small>
          <b>
            {rub(d.price)} <span>за слот в месяц</span>
          </b>
          <p>
            {d.days
              ? "Бесплатных дней с первого реального выезда · " + d.days
              : "Без пробного периода"}
          </p>
        </div>
        <button onClick={() => show(true)}>Изменить тариф</button>
      </div>
      {plan && (
        <EditSheet
          title="Новый тариф"
          path="admin/plan"
          close={() => show(false)}
          payload={(v) => ({
            price: Math.round(+v.price.replace(",", ".") * 100),
            days: +v.days,
          })}
          fields={[
            {
              key: "price",
              label: "Цена за слот в месяц, ₽",
              value: d.price / 100,
              pattern: "[0-9]+([.,][0-9]{1,2})?",
              hint: "Укажите сумму больше нуля с точностью до копеек.",
            },
            {
              key: "days",
              label: "Бесплатных дней",
              value: d.days,
              max: 36500,
            },
          ]}
        />
      )}
      <h3>Счета</h3>
      <SearchList
        items={d.invoices}
        search={(x) => [company(d, x.carrier_id), rub(x.price)]}
        placeholder="Компания или номер счёта"
        options={{
          "": "Все счета",
          pending: "Ожидают оплаты",
          paid: "Оплаченные",
        }}
        filter={(x) => (x.paid ? "paid" : "pending")}
        empty="Выставленных счетов пока нет"
        render={(x) => <Invoice x={x} name={company(d, x.carrier_id)} />}
      />
    </>
  );
}
function Invoice({ x, name }: { x: Data; name: string }) {
  const a = useAction({ label: name + " · " + rub(x.price) });
  return (
    <div className="ad-record">
      <Meta>
        <b>{name}</b>
        <Tag state={x.paid ? "active" : "pending"}>
          {x.paid ? "Оплачен" : "Ожидает оплаты"}
        </Tag>
      </Meta>
      <small>
        Счёт № {x.id} · {stamp(x.created)} · {slots(x.slots)}
      </small>
      <Meta>
        <strong>{rub(x.price)}</strong>
        {x.paid ? (
          <small>Оплата · {stamp(x.paid)}</small>
        ) : (
          <button
            disabled={a.busy}
            onClick={() => a.run("admin/pay", { id: x.id })}
          >
            Платёж получен
          </button>
        )}
      </Meta>
      {a.feedback}
    </div>
  );
}

function reviewState(x: Data) {
  return x.visible && (!x.detail.reply || x.detail.replyVisible)
    ? "active"
    : !x.visible && x.detail.moderated
      ? "hidden"
      : "pending";
}
export function Reviews({ d, carrier }: PageProps) {
  return (
    <SearchList
      items={d.reviews}
      placeholder="Отзыв, имя или компания"
      search={(x) => [
        x.detail.text,
        x.detail.reply,
        x.driver__name,
        company(d, x.seat__trip__carrier_id),
      ]}
      filter={reviewState}
      options={{
        "": "Все отзывы",
        pending: "На проверке",
        active: "Одобренные",
        hidden: "Скрытые",
      }}
      empty="Отзывов пока нет"
      render={(x) => (
        <Review
          x={x}
          carrier={carrier}
          name={company(d, x.seat__trip__carrier_id)}
        />
      )}
    />
  );
}
function Review({
  x,
  name,
  carrier,
}: {
  x: Data;
  name: string;
  carrier?: number;
}) {
  const a = useAction({ label: name + " · отзыв № " + x.id });
  const state = reviewState(x);
  return (
    <article className="ad-record">
      <Meta>
        <span className="ad-rating" aria-label={x.score + " из 5"}>
          {[1, 2, 3, 4, 5].map((i) => (
            <Star
              key={i}
              size={17}
              fill={x.score >= i ? "currentColor" : "none"}
            />
          ))}
        </span>
        <Tag state={state}>
          {state === "active"
            ? "Одобрен"
            : state === "hidden"
              ? "Скрыт"
              : x.visible
                ? "Ответ на проверке"
                : "На проверке"}
        </Tag>
      </Meta>
      <small>
        {name} · {x.driver__name} · рейс № {x.seat__trip_id}
      </small>
      <p>{String(x.detail.text || "Без комментария")}</p>
      {x.detail.reply && (
        <div className="ad-inset">
          <small>Ответ перевозчика</small>
          <p>{String(x.detail.reply)}</p>
        </div>
      )}
      <div className="ad-actions">
        {carrier ? (
          <button
            disabled={a.busy}
            onClick={() => a.run("company/reply", { carrier, id: x.id })}
          >
            {x.detail.reply ? "Изменить ответ" : "Ответить"}
          </button>
        ) : (
          [true, false]
            .filter((v) => (v ? state !== "active" : state !== "hidden"))
            .map((v) => (
              <button
                key={String(v)}
                disabled={a.busy}
                className={v ? "" : "ad-danger"}
                onClick={() =>
                  a.run("admin/moderate", { id: x.id, visible: v })
                }
              >
                {v ? "Опубликовать" : "Скрыть"}
              </button>
            ))
        )}
      </div>
      {a.feedback}
    </article>
  );
}
export function Cases({ d, carrier }: PageProps) {
  return (
    <SearchList
      items={d.cases}
      placeholder="Номер, причина или рейс"
      search={(x) => [
        x.kind,
        x.detail.reason === "sms"
          ? "СМС"
          : x.detail.reason === "ticket"
            ? "Билетная система"
            : "",
        x.detail.reason,
        x.detail.appeal,
        x.detail.resolution,
        x.trip_id,
        company(d, x.carrier_id),
      ]}
      filter={(x) => (x.closed ? "closed" : "open")}
      options={{ "": "Все обращения", open: "Открытые", closed: "Закрытые" }}
      empty="Обращений пока нет"
      render={(x) => (
        <Case x={x} carrier={carrier} name={company(d, x.carrier_id)} />
      )}
    />
  );
}
function Case({
  x,
  name,
  carrier,
}: {
  x: Data;
  name: string;
  carrier?: number;
}) {
  const a = useAction({ label: x.kind + " · " + name });
  const details = x.detail;
  const refusal = x.kind === "Отказ в посадке";
  const reason =
    details.reason === "sms"
      ? "СМС"
      : details.reason === "ticket"
        ? "Билетная система"
        : details.reason;
  return (
    <article className="ad-record">
      <Meta>
        <b>{x.kind}</b>
        <Tag state={x.closed ? "active" : "pending"}>
          {x.closed ? "Закрыто" : "Открыто"}
        </Tag>
      </Meta>
      <small>
        № {x.id} · {name}
        {x.trip_id && " · рейс № " + x.trip_id}
        {details.job && " · задание № " + details.job}
      </small>
      {reason && <p>{String(reason)}</p>}
      {details.action && (
        <small>
          {eventName(details.action)} · событие {details.seq}
        </small>
      )}
      {details.appeal && (
        <div className="ad-inset">
          <small>Запрос на пересмотр</small>
          <p>{String(details.appeal)}</p>
        </div>
      )}
      {details.resolution && (
        <div className="ad-inset">
          <small>
            {x.closed ? "Решение" : "Предыдущее решение"}
            {refusal &&
              (details.confirmed
                ? " · отказ подтверждён"
                : " · отказ не подтверждён")}
          </small>
          <p>{details.resolution}</p>
        </div>
      )}
      {!x.closed && (
        <div className="ad-actions">
          {carrier && (refusal || x.kind === "Жалоба на отзыв") ? (
            <small>На проверке платформы</small>
          ) : refusal ? (
            [true, false].map((v) => (
              <button
                key={String(v)}
                className={v ? "" : "soft"}
                disabled={a.busy}
                onClick={() =>
                  a.run("admin/resolve", { id: x.id, confirmed: v })
                }
              >
                {v ? "Отказ подтверждён" : "Отказ не подтверждён"}
              </button>
            ))
          ) : (
            <button
              disabled={a.busy}
              onClick={() =>
                carrier
                  ? a.run("company/resolve", { carrier, id: x.id })
                  : a.run("admin/resolve", { id: x.id })
              }
            >
              Зафиксировать решение
            </button>
          )}
        </div>
      )}
      {a.feedback}
    </article>
  );
}

export function Delivery({ d, carrier }: PageProps) {
  const [view, pick] = useState("jobs");
  const channel = (x: Data) => (x.kind === "sms" ? "СМС" : "Билетная система");
  const views: [string, string, number][] = [
    ["jobs", "Очередь", d.jobCount ?? d.jobs.length],
    ["failed", "Ошибки", d.failures],
    ["receipts", "Квитанции", d.receiptCount ?? d.receipts.length],
  ];
  const items =
    view === "failed"
      ? d.jobs.filter((x: Data) => x.state === "failed")
      : d[view];
  return (
    <>
      <Summary
        items={[
          ["СМС отправлено", d.smsUsed, MessageSquare, "green"],
          ["Остаток демо", Math.max(0, 10000 - d.smsUsed), Send, "blue"],
          [
            "Сбои",
            d.failures,
            d.failures ? CircleAlert : CircleCheck,
            d.failures ? "red" : "green",
          ],
        ]}
      />
      <small>
        Ошибок СМС · {d.errors}. Резервную передачу выполняет диспетчер
        перевозчика.
      </small>
      <div className="ad-segments">
        {views.map(([key, label, count]) => (
          <button
            key={key}
            aria-pressed={key === view}
            onClick={() => pick(key)}
          >
            {label} <span>{count}</span>
          </button>
        ))}
      </div>
      <SearchList
        items={items}
        key={view}
        search={(x) => [
          x.trip_id,
          x.receipt,
          company(d, x.carrier_id),
          channel(x),
          status[x.state],
        ]}
        placeholder="Рейс, компания, квитанция"
        options={{ "": "Все каналы", sms: "СМС", ticket: "Билетная система" }}
        filter={(x) => x.kind}
        empty={
          view === "failed"
            ? "Ошибок доставки нет"
            : view === "receipts"
              ? "Квитанций пока нет"
              : "Очередь пуста"
        }
        render={(x) => (
          <details className="ad-expand">
            <summary>
              <Badge
                icon={x.kind === "sms" ? MessageSquare : ReceiptText}
                color={x.kind === "sms" ? "blue" : "purple"}
              />
              <span>
                <b>
                  {channel(x)}
                  {x.trip_id && " · рейс № " + x.trip_id}
                </b>
                <small>
                  {company(d, x.carrier_id)} · № {x.id}
                </small>
                {x.deadline &&
                  x.state === "waiting" &&
                  Date.now() - Date.parse(x.created) > 300000 && (
                    <small className="ad-late">
                      Без ответа{" "}
                      {Math.floor((Date.now() - Date.parse(x.created)) / 60000)}{" "}
                      мин
                    </small>
                  )}
              </span>
              <Tag state={x.state} />
              <ChevronRight size={18} />
            </summary>
            <div className="ad-info">
              <small>
                Создано · {stamp(x.created)} · Попыток · {x.attempts}
              </small>
              {x.due && x.state !== "failed" && (
                <small>Плановая отправка · {stamp(x.due)}</small>
              )}
              {x.deadline && <small>Срок · {stamp(x.deadline)}</small>}
              {x.receipt && <b>Квитанция · {x.receipt}</b>}
              {carrier && ["failed", "waiting"].includes(x.state) && (
                <Fallback carrier={carrier} id={x.id} />
              )}
            </div>
          </details>
        )}
      />
    </>
  );
}
function Fallback({ carrier, id }: { carrier: number; id: number }) {
  const a = useAction();
  return (
    <>
      <button
        className="soft"
        disabled={a.busy}
        onClick={() => a.run("company/fallback", { carrier, id })}
      >
        Резервный канал
      </button>
      {a.feedback}
    </>
  );
}

const groups: Record<string, string> = {
  admin: "Администрирование",
  company: "Перевозчики",
  sales: "Бронирование",
  travel: "Рейсы",
  profile: "Аккаунты",
};
const symbols: Record<string, LucideIcon> = {
  admin: Settings2,
  company: Building2,
  sales: ReceiptText,
  travel: BusFront,
  profile: UserRound,
};
export function Journal({ d }: PageProps) {
  const actor = (x: Data) =>
    x.actor_id
      ? (x.actor__name || "Пользователь") + " · № " + x.actor_id
      : "Система";
  const title = (x: Data) =>
    eventName(x.kind) +
    (x.info.state && status[x.info.state] ? " · " + status[x.info.state] : "") +
    (typeof x.info.visible === "boolean"
      ? x.info.visible
        ? " · опубликован"
        : " · скрыт"
      : "");
  return (
    <>
      <small>
        Загружено событий · {d.events.length} из {d.eventCount}
      </small>
      <SearchList
        items={d.events}
        placeholder="Событие, имя или рейс"
        search={(x) => [
          actor(x),
          title(x),
          x.kind,
          x.info.reason,
          x.info.record,
          x.trip_id,
          company(d, x.carrier_id),
          stamp(x.at),
        ]}
        options={{ "": "Все события", ...groups }}
        filter={(x) => eventGroup(x.kind)}
        empty="Событий пока нет"
        render={(x) => {
          const group = eventGroup(x.kind);
          return (
            <details className="ad-expand ad-event">
              <summary>
                <Badge
                  icon={symbols[group]}
                  color={
                    group === "admin"
                      ? "purple"
                      : group === "sales"
                        ? "green"
                        : "blue"
                  }
                />
                <span>
                  <b>{title(x)}</b>
                  <small>
                    {actor(x)}
                    {x.trip_id && " · рейс № " + x.trip_id}
                  </small>
                </span>
                <time dateTime={x.at}>{stamp(x.at)}</time>
                <ChevronRight size={18} />
              </summary>
              <div className="ad-info">
                <small>
                  Событие № {x.id} · {groups[group]} ·{" "}
                  {new Date(x.at).toLocaleString("ru")}
                </small>
                {x.carrier_id && <p>{company(d, x.carrier_id)}</p>}
                {typeof x.info.record === "number" && (
                  <small>Запись № {x.info.record}</small>
                )}
                {typeof x.info.reason === "string" && <p>{x.info.reason}</p>}
                {typeof x.info.minutes === "number" && (
                  <p>Задержка · {x.info.minutes} мин</p>
                )}
                {typeof x.info.seatId === "number" && (
                  <small>Запись места № {x.info.seatId}</small>
                )}
              </div>
            </details>
          );
        }}
      />
    </>
  );
}
