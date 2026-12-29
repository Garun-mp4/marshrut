import { Empty } from "./Entry";
import { dayGroups } from "./features";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useContext, useEffect, Fragment } from "react";
import {
  useLocation,
  useNavigate,
  useSearchParams,
  Link,
} from "react-router-dom";
import { CheckCheck, ChevronRight } from "lucide-react";
import { type Data, api } from "./net";
import { Wait, Session, useAction, localDate, time } from "./ui";

const filters = { all: "Все", unread: "Непрочитанные", reply: "Нужен ответ" };
const day = (at: string) =>
  new Date(at).toLocaleDateString("ru", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
let saved: { key: string; user: number; y: number } | undefined;
export function Notices() {
  const { id } = useContext(Session),
    nav = useNavigate(),
    { key } = useLocation();
  const [params, set] = useSearchParams(),
    filter = params.get("filter") || "all";
  const q = useInfiniteQuery({
    queryKey: ["notices", id, filter],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const data = await api(
        "notices?filter=" + filter + (pageParam ? "&before=" + pageParam : ""),
      );
      if (data.user !== id) throw Error("Сеанс изменился");
      return data as Data;
    },
    getNextPageParam: (last) => (last.more ? last.items.at(-1).id : undefined),
    refetchInterval: 10000,
    retry: 1,
  });
  const action = useAction();
  const first = q.data?.pages[0];
  useEffect(() => {
    if (first && saved?.user === id && saved?.key === key) {
      const y = saved.y;
      const frame = requestAnimationFrame(() => {
        window.scrollTo(0, y);
        saved = undefined;
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [first, key, id]);
  if (!first || first.user !== id) return <Wait q={q} />;
  const items: Data[] = q.data!.pages.flatMap((p) => p.items);
  const groups = dayGroups(items);
  return (
    <div className="narrow stack service">
      <div className="row">
        <h1>Уведомления</h1>
        {!!first.unread && (
          <button
            className="plain"
            disabled={action.busy}
            onClick={() =>
              action.run(
                "notices/read",
                { snapshot: first.snapshot },
                undefined,
                "Уведомления прочитаны",
              )
            }
          >
            <CheckCheck size={18} />
            Прочитать все
          </button>
        )}
      </div>
      <div className="choices">
        {Object.entries(filters).map(([k, v]) => (
          <button
            key={k}
            className="soft"
            aria-pressed={filter === k}
            onClick={() => {
              set({ filter: k }, { replace: true });
              window.scrollTo(0, 0);
            }}
          >
            {v}
          </button>
        ))}
      </div>
      {action.feedback}
      {(q.isPaused || q.isError) && <Wait q={q} />}
      {!items.length && (
        <Empty
          icon={CheckCheck}
          title={
            filter === "reply"
              ? "Сейчас отвечать не нужно"
              : filter === "unread"
                ? "Всё прочитано"
                : "Уведомлений пока нет"
          }
        >
          {filter !== "reply" && filter !== "unread" && (
            <p>Здесь появятся изменения поездок и напоминания</p>
          )}
          <Link to="/app/orders">Мои поездки</Link>
        </Empty>
      )}
      {items.map((n, i) => {
        const info = n.snapshot,
          start = { at: info.departure, zone: info.zone };
        return (
          <Fragment key={n.id}>
            {groups[i] && <h2 className="feed-date">{day(n.at)}</h2>}
            <button
              className="panel feed-item"
              aria-busy={action.busy}
              onClick={() => {
                saved = { key, user: id, y: window.scrollY };
                action.run(
                  "notices/read",
                  { id: n.id },
                  () => {
                    if (info.request) nav("/app/waitlist/" + info.request);
                    else if (n.order_id)
                      nav("/app/orders/" + n.order_id + "#seat-" + n.seat_id, {
                        state: { notice: n.id },
                      });
                    else nav("/app");
                  },
                  "",
                );
              }}
            >
              <small>
                {new Date(n.at).toLocaleTimeString("ru", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {!n.read_at && <strong> · Новое</strong>}
                {n.actionable && " · Нужен ответ"}
              </small>
              <h3>{info.title}</h3>
              <span>
                {info.route} · {localDate(start)}, {time(start)}
                {info.number ? " · №\u00a0" + info.number : ""}
              </span>
              <small>{info.stop} · местное время</small>
              <span>{info.text}</span>
              {n.resolution && <b>{n.resolution}</b>}
              <strong>
                {info.request
                  ? "К заявке"
                  : n.order_id
                    ? "К поездке"
                    : "Найти рейс"}{" "}
                <ChevronRight size={16} />
              </strong>
            </button>
          </Fragment>
        );
      })}
      {q.hasNextPage && (
        <button
          className="soft"
          disabled={q.isFetching}
          onClick={() => q.fetchNextPage()}
        >
          Показать ещё
        </button>
      )}
      <Link to="/app/profile">Настройки в профиле</Link>
    </div>
  );
}
