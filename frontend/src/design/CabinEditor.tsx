import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Armchair,
  ArrowDown,
  ArrowUp,
  Ban,
  CopyPlus,
  DoorOpen,
  LayoutGrid,
  MoveVertical,
  Plus,
  Redo2,
  SquareDashed,
  Trash2,
  Undo2,
} from "lucide-react";
import { Cabin, type CabinTarget } from "./Cabin";
import { Button } from "./controls";
import { Switch } from "../ProfileControls";
import { Sheet } from "../Sheet";
import { useDecision } from "../Decision";
import { plural } from "../profileTools";
import { NEW_SEAT, reconcile, templateRow, templates } from "../catalog";
import "./cabin-editor.css";

type Layout = ReturnType<typeof reconcile>;
const elements = [
  [NEW_SEAT, "Кресло", Armchair],
  [-1, "Проход", MoveVertical],
  [-2, "Дверь", DoorOpen],
  [0, "Пусто", SquareDashed],
] as const;
const modes = ["Схема", "Резерв", "Вид пассажира"];

export function CabinEditor({
  value,
  onChange,
  startReserve = false,
}: {
  value: Layout;
  onChange: (next: Layout) => void;
  startReserve?: boolean;
}) {
  const { rows, count, quota } = value;
  const [mode, setMode] = useState(startReserve ? 1 : 0);
  const [target, select] = useState<CabinTarget | null>(null);
  const [patterns, showPatterns] = useState(false);
  const [past, setPast] = useState<Layout[]>([]);
  const [future, setFuture] = useState<Layout[]>([]);
  const [error, warn] = useState("");
  const decide = useDecision();
  const builder = useRef<HTMLDivElement>(null);
  const moved = useRef<{ from: number; to: number } | null>(null);
  const i = target?.row ?? rows.length,
    j = target?.column;
  const row = rows[i],
    cell = j != null ? row[j] : undefined;
  const reserve = mode === 1,
    preview = mode === 2;
  const reserved = (n: number) => n > 0 && !quota.includes(n);
  const title = !row
    ? "Добавить ряд"
    : patterns
      ? "Заменить ряд " + (i + 1)
      : cell == null
        ? "Ряд " + (i + 1)
        : (cell > 0
            ? "Место " + cell
            : elements.find(([n]) => n === cell)?.[1]) +
          " · ряд " +
          (i + 1);

  function apply(next: Layout) {
    setPast([...past.slice(-24), value]);
    setFuture([]);
    onChange(next);
    select(null);
    warn("");
  }
  function toggle(n: number) {
    apply({
      ...value,
      quota: reserved(n) ? [...quota, n] : quota.filter((v) => v !== n),
    });
  }
  function undo(redo = false) {
    const from = redo ? future : past;
    const next = from.at(-1);
    if (!next) return;
    setPast(redo ? [...past, value] : past.slice(0, -1));
    setFuture(redo ? future.slice(0, -1) : [...future, value]);
    onChange(next);
    warn("");
  }
  useEffect(() => {
    if (preview || target) return;
    function keyboard(e: KeyboardEvent) {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        e.defaultPrevented ||
        document.querySelector("dialog[open]")
      )
        return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input,textarea,select,[contenteditable]")
      )
        return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      e.preventDefault();
      undo(key === "y" || e.shiftKey);
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  });

  function open(t: CabinTarget) {
    if (reserve && t.column != null) return toggle(rows[t.row][t.column]);
    showPatterns(t.row === rows.length);
    warn("");
    select(t);
  }
  async function update(next: number[][], remove = false) {
    const layout = reconcile(next, quota);
    if (layout.count < 1) return warn("Оставьте хотя бы одно кресло в салоне.");
    if (layout.count > 80)
      return warn("В салоне может быть до 80 мест. Уберите лишние кресла.");
    if (next[i]?.every((n) => n === 0) && !remove)
      return warn("Нельзя оставить ряд пустым. Удалите его через номер ряда.");
    const lost =
      row?.filter((n) => reserved(n) && !next.some((r) => r.includes(n))) ?? [];
    if (remove || lost.length) {
      const message = lost.length
        ? (lost.length === 1
            ? "Снимется резерв с места № "
            : "Снимется резерв с мест № ") +
          lost.join(", ") +
          ". "
        : "";
      if (
        !(await decide({
          title: remove
            ? "Удалить ряд № " + (i + 1) + "?"
            : "Снять резерв при замене?",
          message:
            message +
            "Номера мест обновятся автоматически." +
            (remove ? "" : " Новые кресла будут доступны онлайн."),
          accept: remove ? "Удалить ряд" : "Заменить",
          danger: true,
        }))
      )
        return;
    }
    apply(layout);
  }
  function replace(pattern: number[]) {
    const next = rows.slice();
    next[i] = templateRow(pattern, row);
    if (
      row &&
      row.every((n, k) => n === next[i][k]) &&
      row.length === next[i].length
    )
      return select(null);
    void update(next);
  }
  function copy() {
    const next = rows.slice();
    next.splice(i + 1, 0, templateRow(row));
    void update(next);
  }
  function move(delta: number) {
    const next = rows.slice();
    [next[i], next[i + delta]] = [next[i + delta], next[i]];
    moved.current = { from: i, to: i + delta };
    apply(reconcile(next, quota));
  }
  useLayoutEffect(() => {
    if (!moved.current || !builder.current) return;
    const { from, to } = moved.current;
    moved.current = null;
    const lines = builder.current.querySelectorAll<HTMLElement>(".seatrow");
    const handle = lines[to].querySelector<HTMLButtonElement>(".row-handle");
    handle?.focus({ preventScroll: true });
    handle?.scrollIntoView({ block: "nearest" });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const index of [from, to]) {
      const line = lines[index];
      line.dataset.move = index === Math.min(from, to) ? "up" : "down";
      line.addEventListener("animationend", () => delete line.dataset.move, {
        once: true,
      });
    }
  }, [rows]);

  return (
    <div className="cabin-editor stack">
      <div className="cabin-tools">
        <div className="row">
          <b role="status">
            {count} {plural(count, ["место", "места", "мест"])}
            <span>
              {quota.length} онлайн · {count - quota.length} в резерве
            </span>
          </b>
          {!preview && (
            <div className="cabin-history">
              <Button
                className="round"
                disabled={!past.length}
                aria-label="Отменить"
                aria-keyshortcuts="Control+Z Meta+Z"
                onClick={() => undo()}
              >
                <Undo2 size={19} />
              </Button>
              <Button
                className="round"
                disabled={!future.length}
                aria-label="Повторить"
                aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z"
                onClick={() => undo(true)}
              >
                <Redo2 size={19} />
              </Button>
            </div>
          )}
        </div>
        <div className="seg" role="group" aria-label="Режим схемы">
          {modes.map((label, k) => (
            <Button
              key={label}
              aria-pressed={mode === k}
              onClick={() => setMode(k)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {!preview && (
        <small>
          {reserve
            ? "Нажмите на кресло, чтобы оставить его перевозчику или снова открыть онлайн."
            : "Нажмите на место или номер ряда. Номера мест обновятся автоматически."}
        </small>
      )}
      <div ref={builder} className={"builder" + (preview ? "" : " with-rows")}>
        <Cabin
          bus={value}
          taken={Object.fromEntries(
            rows
              .flat()
              .filter(reserved)
              .map((n) => [n, "offline"]),
          )}
          edit={preview ? undefined : { active: target, reserve, open }}
        />
      </div>
      {mode === 0 && (
        <Button
          variant="soft"
          aria-haspopup="dialog"
          aria-expanded={target?.row === rows.length}
          onClick={(e) =>
            open({ row: rows.length, column: null, anchor: e.currentTarget })
          }
        >
          <Plus size={18} />
          Добавить ряд
        </Button>
      )}
      {target && (
        <Sheet
          title={title}
          anchor={target.anchor}
          animate
          close={() => select(null)}
        >
          {patterns ? (
            <div className="cabin-patterns">
              {Object.entries(templates).map(([label, pattern], index) => (
                <Button
                  key={label}
                  autoFocus={!!row && index === 0}
                  variant="soft"
                  onClick={() => replace(pattern)}
                >
                  <span className="mini-layout" aria-hidden>
                    <span>
                      {pattern.map((x, k) => (
                        <i key={k} style={{ opacity: x > 0 ? 1 : 0 }} />
                      ))}
                    </span>
                  </span>
                  {label}
                </Button>
              ))}
            </div>
          ) : cell != null ? (
            <>
              <div className="cell-types">
                {elements.map(([n, label, Icon]) => {
                  const active = cell > 0 ? n === NEW_SEAT : cell === n;
                  return (
                    <Button
                      key={label}
                      aria-pressed={active}
                      disabled={active}
                      onClick={() =>
                        update(
                          rows.map((r, y) =>
                            y === i ? r.map((x, z) => (j === z ? n : x)) : r,
                          ),
                        )
                      }
                    >
                      <Icon size={21} aria-hidden />
                      {label}
                    </Button>
                  );
                })}
              </div>
              {cell > 0 && (
                <div className="cell-reserve">
                  <Switch
                    title="Только у перевозчика"
                    hint=""
                    icon={Ban}
                    value={reserved(cell)}
                    on={() => toggle(cell)}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              <Button variant="soft" onClick={copy}>
                <CopyPlus size={18} />
                Повторить ряд ниже
              </Button>
              <div className="actions">
                <Button
                  variant="soft"
                  disabled={i === 0}
                  onClick={() => move(-1)}
                >
                  <ArrowUp size={18} />
                  Выше
                </Button>
                <Button
                  variant="soft"
                  disabled={i === rows.length - 1}
                  onClick={() => move(1)}
                >
                  <ArrowDown size={18} />
                  Ниже
                </Button>
              </div>
              <Button
                variant="soft"
                onClick={() => {
                  warn("");
                  showPatterns(true);
                }}
              >
                <LayoutGrid size={18} />
                Заменить ряд
              </Button>
              {rows.length > 1 && (
                <Button
                  className="remove-row"
                  onClick={() =>
                    update(
                      rows.filter((_, k) => k !== i),
                      true,
                    )
                  }
                >
                  <Trash2 size={18} />
                  Удалить ряд
                </Button>
              )}
              {row.some(reserved) && (
                <small>В копии ряда все кресла будут доступны онлайн.</small>
              )}
            </>
          )}
          {patterns && <small>Новые кресла доступны онлайн.</small>}
          {error && <small role="alert">{error}</small>}
        </Sheet>
      )}
    </div>
  );
}
