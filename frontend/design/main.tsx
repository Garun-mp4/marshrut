import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { HashRouter, Link, useLocation } from "react-router-dom";
import Markdown from "react-markdown";
import {
  ArrowRight,
  ArrowLeft,
  BookOpen,
  BusFront,
  Check,
  CheckCheck,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Download,
  Grid2X2,
  Layers,
  LayoutTemplate,
  Menu,
  MessageSquare,
  MousePointerClick,
  Navigation,
  Palette,
  PanelsTopLeft,
  PersonStanding,
  Search,
  SlidersHorizontal,
  Sparkles,
  Ticket,
  Type,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  Button,
  SiteHeader,
  Sheet,
  Tick,
  RouteMap,
  Tag,
  Panel,
} from "../src/design";
import { Example, hasExample, RouteTimes } from "./examples";
import source from "../../DESIGN.md?raw";
import "../src/base.css";
import { bindInteractions } from "../src/design/interaction";
import "../src/profile.css";
import "../src/trip.css";
import "../src/service.css";
import "./guide.css";

const text = source.replace(/\r\n/g, "\n");
const [intro, ...parts] = text.trim().split(/\n## /);
const pages = parts.map((part) => {
  const [heading, lead, ...content] = part.split(/\n\s*\n/);
  const match = heading.match(/^(.+?) <!-- ([a-z-]+) -->$/);
  if (!match) throw new Error("Проверьте заголовок DESIGN.md — " + heading);
  const [, title, id] = match;
  const body = content.join("\n\n");
  return { title, id, lead, body: body.trim() };
});
const topics = [
  { title: "Обзор", id: "", lead: intro.split("\n\n")[1], body: "" },
  ...pages,
];
const icons: Record<string, LucideIcon> = {
  "": Grid2X2,
  start: BookOpen,
  structure: LayoutTemplate,
  roles: Users,
  color: Palette,
  type: Type,
  layout: Grid2X2,
  motion: Sparkles,
  navigation: Navigation,
  buttons: MousePointerClick,
  fields: SlidersHorizontal,
  cards: Layers,
  dialogs: PanelsTopLeft,
  states: MessageSquare,
  seats: BusFront,
  access: PersonStanding,
  check: ClipboardCheck,
};
const groups: Record<string, string> = {
  "": "Руководство",
  color: "Основы",
  navigation: "Компоненты",
  access: "Качество",
};
const normalize = (s: string) => s.toLowerCase().replaceAll("ё", "е").trim();
function Contents({ close }: { close?: () => void }) {
  const [query, type] = useState("");
  const { pathname } = useLocation();
  const matches = topics.filter((p) =>
    normalize(query)
      .split(/\s+/)
      .every((w) =>
        normalize(p.title + " " + p.lead + " " + p.body).includes(w),
      ),
  );
  return (
    <nav aria-label="Содержание" className="ds-contents">
      <div className="ds-search">
        <Search size={18} aria-hidden />
        <input
          aria-label="Поиск по гиду"
          placeholder="Поиск по гиду"
          value={query}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.stopPropagation();
              e.preventDefault();
              type("");
            }
          }}
        />
        {query && (
          <Button
            variant="plain"
            aria-label="Сбросить поиск"
            onClick={() => type("")}
          >
            <X size={18} />
          </Button>
        )}
      </div>
      {query && (
        <small role="status">
          {matches.length
            ? "Найдено разделов · " + matches.length
            : "Совпадений нет. Попробуйте другое слово."}
        </small>
      )}
      {matches.map((p) => {
        const Icon = icons[p.id] ?? BookOpen;
        return (
          <div key={p.id}>
            {!query && groups[p.id] && <small>{groups[p.id]}</small>}
            <Link
              to={"/" + p.id}
              onClick={() => {
                type("");
                close?.();
              }}
              aria-current={pathname === "/" + p.id ? "page" : undefined}
            >
              <Icon size={19} />
              {p.title}
            </Link>
          </div>
        );
      })}
    </nav>
  );
}
function CopyText({
  value,
  label = "Копировать",
  compact = false,
}: {
  value: string;
  label?: string;
  compact?: boolean;
}) {
  const [done, set] = useState(false),
    [manual, show] = useState(false);
  useEffect(() => {
    if (done) {
      const t = setTimeout(() => set(false), 2200);
      return () => clearTimeout(t);
    }
  }, [done]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      set(true);
    } catch {
      show(true);
    }
  }
  return (
    <>
      <Button
        variant="plain"
        className="ds-copy"
        aria-label={done ? "Скопировано" : label}
        onClick={copy}
      >
        {done ? <CheckCheck size={18} /> : <Copy size={17} />}
        <span aria-live="polite" className={compact ? "ds-hide" : ""}>
          {done ? "Скопировано" : label}
        </span>
      </Button>
      {manual &&
        createPortal(
          <Sheet title="Скопировать текст" close={() => show(false)}>
            <p>
              Браузер ограничил доступ к буферу. Выделите текст и нажмите Ctrl+C
              или выберите «Копировать».
            </p>
            <textarea
              aria-label="Текст для копирования"
              className="ds-text"
              readOnly
              rows={8}
              value={value}
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.currentTarget.select()}
            />
          </Sheet>,
          document.body,
        )}
    </>
  );
}
const fileURL = URL.createObjectURL(
  new Blob([source], { type: "text/markdown;charset=utf-8" }),
);
function DownloadFile() {
  return (
    <a
      className="ds-download"
      download="DESIGN.md"
      href={fileURL}
      aria-label="Скачать DESIGN.md"
    >
      <Download size={18} />
      <span>DESIGN.md</span>
    </a>
  );
}
function Article({ children }: { children: string }) {
  return (
    <div className="ds-prose">
      <Markdown
        components={{
          h3: ({ children }) => <h2>{children}</h2>,
          blockquote: ({ children, node }) => (
            <blockquote
              className={
                node?.children.some(
                  (c) =>
                    c.type === "element" &&
                    c.children.some(
                      (b) =>
                        b.type === "element" &&
                        b.tagName === "strong" &&
                        b.children.some(
                          (t) => t.type === "text" && t.value === "Ошибка",
                        ),
                    ),
                )
                  ? "ds-wrong"
                  : "ds-good"
              }
            >
              {children}
            </blockquote>
          ),
          pre: ({ children, node }) => {
            const el = node?.children[0],
              code = el?.type === "element" ? el.children[0] : undefined;
            return (
              <div className="ds-code">
                <div className="row">
                  <b>TSX</b>
                  {code?.type === "text" && <CopyText value={code.value} />}
                </div>
                <pre tabIndex={0}>{children}</pre>
              </div>
            );
          },
        }}
      >
        {children}
      </Markdown>
    </div>
  );
}
function Header() {
  const [menu, open] = useState(false);
  const loc = useLocation();
  useEffect(() => open(false), [loc.key]);
  return (
    <>
      <SiteHeader>
        <span className="ds-label">Дизайн-система</span>
        <CopyText value={source} label="Копировать для ИИ" compact />
        <DownloadFile />
        <Button
          variant="plain"
          className="ds-menu"
          aria-label="Открыть разделы"
          onClick={() => open(true)}
        >
          <Menu size={22} />
        </Button>
      </SiteHeader>
      {menu && (
        <Sheet close={() => open(false)} title="Разделы">
          <Contents close={() => open(false)} />
        </Sheet>
      )}
    </>
  );
}
function Overview() {
  return (
    <>
      <section className="ds-hero">
        <div className="ds-hero-copy">
          <h1>Дизайн-система</h1>
          <p>{topics[0].lead}</p>
          <Link className="btn" to="/start">
            Начать работу <ArrowRight size={18} />
          </Link>
        </div>
        <div className="ds-art" aria-hidden="true">
          <RouteMap />
          <div className="ds-paper">
            <div className="row">
              <b>
                <Ticket size={17} /> 18 июля
              </b>
              <Tag state="active">По расписанию</Tag>
            </div>
            <RouteTimes />
            <div className="row">
              <small>
                Место <b>07</b>
              </small>
              <i />
            </div>
          </div>
        </div>
      </section>
      <h2 className="ds-sub">Ключевые разделы</h2>
      <div className="ds-highlights">
        {(
          [
            [
              "structure",
              "Логика экрана",
              "Когда выбрать страницу, вкладку или окно",
              <div className="ds-wire">
                <i />
                <i />
                <i />
                <i />
              </div>,
            ],
            [
              "color",
              "Цвет",
              "Палитра и назначение каждого оттенка",
              <div className="ds-chips">
                <i />
                <i />
                <i />
                <i />
              </div>,
            ],
            [
              "buttons",
              "Компоненты",
              "Кнопки, формы и другие элементы в действии",
              <div className="ds-controls">
                <i />
                <i>
                  <Check size={16} />
                </i>
                <i />
              </div>,
            ],
          ] as [string, string, string, ReactNode][]
        ).map(([id, title, desc, art]) => (
          <Link to={"/" + id} className="panel" key={id}>
            {art}
            <h3>
              {title}
              <ChevronRight size={19} />
            </h3>
            <small>{desc}</small>
          </Link>
        ))}
      </div>
      <div className="panel ds-handoff">
        <div>
          <h2>Для нового чата</h2>
          <p>
            Прикрепите DESIGN.md к задаче или скопируйте весь гид в сообщение.
          </p>
        </div>
        <div className="sample-row">
          <CopyText value={source} label="Копировать" />
          <DownloadFile />
        </div>
      </div>
    </>
  );
}
function Colors() {
  const colors = Array.from(
    text.matchAll(/`--([\w-]+)` (#[a-f0-9]+)\b/g),
    (m) => m[1],
  );
  return (
    <div className="ds-palette">
      {colors.map((name) => {
        const css = "--" + name;
        const value = getComputedStyle(document.documentElement)
          .getPropertyValue(css)
          .trim();
        return (
          <div key={name}>
            <i style={{ background: "var(" + css + ")" }} />
            <div>
              <b>{css}</b>
              <small>{value}</small>
            </div>
            <CopyText
              value={"var(" + css + ")"}
              label={"Копировать " + css}
              compact
            />
          </div>
        );
      })}
    </div>
  );
}
function Checklist({
  body,
  done,
  mark,
}: {
  body: string;
  done: string[];
  mark: (items: string[]) => void;
}) {
  const [list, rest] = body.split(/\n\n(?=### )/);
  const items = list.split("\n").map((s) => s.slice(2));
  return (
    <>
      <Panel className="ds-check">
        <div className="row">
          <b role="status">
            Проверено {done.length} из {items.length}
          </b>
          <Button variant="plain" onClick={() => mark([])}>
            Сбросить
          </Button>
        </div>
        <progress
          value={done.length}
          max={items.length}
          aria-label="Прогресс проверки"
        />
        {items.map((item) => (
          <Tick
            key={item}
            value={done.includes(item)}
            on={(yes: boolean) =>
              mark(yes ? [...done, item] : done.filter((i) => i !== item))
            }
          >
            {item}
          </Tick>
        ))}
        <CopyText
          label="Скопировать отчёт"
          value={items
            .map(
              (item) => "- [" + (done.includes(item) ? "x" : " ") + "] " + item,
            )
            .join("\n")}
        />
      </Panel>
      <Article>{rest}</Article>
    </>
  );
}
function Guide() {
  const [done, mark] = useState<string[]>([]);
  const { pathname } = useLocation();
  const index = topics.findIndex((p) => "/" + p.id === pathname);
  const topic = topics[index];
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    document.title =
      (topic?.title ?? "Раздел не найден") + " · Дизайн-система MARSHRUT";
    main.current?.focus({ preventScroll: true });
  }, [pathname]);
  return (
    <div className="ds">
      <Header />
      <div className="wrap ds-grid">
        <aside>
          <Contents />
        </aside>
        <main ref={main} tabIndex={-1} key={pathname}>
          {topic ? (
            <>
              {index === 0 ? (
                <Overview />
              ) : (
                <>
                  <Link className="ds-back" to="/">
                    <ArrowLeft size={16} /> Обзор
                  </Link>
                  <h1>{topic.title}</h1>
                  <p className="ds-lead">{topic.lead}</p>
                  {topic.id === "color" && <Colors />}
                  {hasExample(topic.id) && (
                    <Example id={topic.id} title={topic.title} />
                  )}
                  {topic.id === "check" ? (
                    <Checklist body={topic.body} done={done} mark={mark} />
                  ) : (
                    <Article>{topic.body}</Article>
                  )}
                </>
              )}
              {index > 0 && (
                <footer className="ds-next">
                  <Link to={"/" + topics[index - 1].id}>
                    <ArrowLeft size={18} />
                    {topics[index - 1].title}
                  </Link>
                  {topics[index + 1] && (
                    <Link to={"/" + topics[index + 1].id}>
                      {topics[index + 1].title}
                      <ArrowRight size={18} />
                    </Link>
                  )}
                </footer>
              )}
            </>
          ) : (
            <Panel>
              <h1>Раздел не найден</h1>
              <Link to="/">К обзору</Link>
            </Panel>
          )}
        </main>
      </div>
    </div>
  );
}
const unbind = bindInteractions(document);
if (import.meta.hot) import.meta.hot.dispose(unbind);
createRoot(document.getElementById("root")!).render(
  <HashRouter>
    <Guide />
  </HashRouter>,
);
