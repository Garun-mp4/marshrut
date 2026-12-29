import { useRef, useState, type ReactNode } from "react";
import {
  Search,
  ListFilter,
  X,
  Inbox,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  type LucideIcon,
} from "lucide-react";
import type { Data } from "../net";
import { Button } from "./controls";
import "../admin.css";
const pageSize = 80;
export function Badge({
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
  const [page, setPage] = useState(0);
  const top = useRef<HTMLSelectElement>(null);
  const normalize = (text: string) =>
    text.toLowerCase().replaceAll("ё", "е").trim();
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const rows = items.filter((x) => {
    if (selected && filter?.(x) !== selected) return false;
    if (!words.length) return true;
    const line = normalize([x.id, "№" + x.id, ...search(x)].join(" "));
    return words.every((w) => line.includes(w));
  });
  // Filter all loaded records, but only mount a page of interactive cards.
  const pages = Math.ceil(rows.length / pageSize);
  const current = Math.max(0, Math.min(page, pages - 1));
  function pager(first: boolean) {
    if (pages < 2) return null;
    function go(next: number) {
      setPage(next);
      top.current?.focus({ preventScroll: true });
      top.current?.scrollIntoView({ block: "center" });
    }
    return (
      <div className="ad-pager">
        <Button
          variant="soft"
          aria-label="Предыдущая страница"
          disabled={!current}
          onClick={() => go(current - 1)}
        >
          <ChevronLeft size={18} />
        </Button>
        <select
          aria-label="Страница списка"
          ref={first ? top : undefined}
          value={current}
          onChange={(e) => go(Number(e.target.value))}
        >
          {Array.from({ length: pages }, (_, i) => (
            <option key={i} value={i}>
              {i * pageSize + 1}–{Math.min(rows.length, (i + 1) * pageSize)} из{" "}
              {rows.length}
            </option>
          ))}
        </select>
        <Button
          variant="soft"
          aria-label="Следующая страница"
          disabled={current + 1 === pages}
          onClick={() => go(current + 1)}
        >
          <ChevronRight size={18} />
        </Button>
      </div>
    );
  }
  return (
    <>
      <div className="ad-tools">
        <div className="ad-search">
          <Search size={19} />
          <input
            aria-label={placeholder}
            placeholder={placeholder}
            value={query}
            onChange={(e) => {
              setPage(0);
              type(e.target.value);
            }}
          />
          {query && (
            <button
              aria-label="Очистить поиск"
              onClick={() => {
                setPage(0);
                type("");
              }}
            >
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
              onChange={(e) => {
                setPage(0);
                select(e.target.value);
              }}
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
      {pager(true)}
      {rows.length ? (
        <div className="ad-list">
          {rows.slice(current * pageSize, (current + 1) * pageSize).map((x) => (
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
                setPage(0);
                type("");
                select("");
              }}
            >
              Сбросить фильтры
            </button>
          )}
        </div>
      )}
      {pager(false)}
    </>
  );
}
