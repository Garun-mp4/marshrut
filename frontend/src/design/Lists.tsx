import { useState, type ReactNode } from "react";
import {
  Search,
  ListFilter,
  X,
  Inbox,
  ChevronDown,
  type LucideIcon,
} from "lucide-react";
import type { Data } from "../net";
import "../admin.css";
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
