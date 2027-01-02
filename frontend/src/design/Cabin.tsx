import {
  Armchair,
  Check,
  LockKeyhole,
  Clock3,
  Ban,
  EllipsisVertical,
  DoorOpen,
  MoveVertical,
  Plus,
} from "lucide-react";
import type { Data } from "../net";
import busFront from "../assets/bus-front.svg";
import busRear from "../assets/bus-rear.svg";
const types: Data = {
  free: ["Свободно", null],
  selected: ["Выбрано", Check],
  taken: ["Занято", LockKeyhole],
  hold: ["Удержание", Clock3],
  offline: ["Только у перевозчика", Ban],
};
export type CabinTarget = {
  row: number;
  column: number | null;
  anchor: HTMLButtonElement;
};
type Editing = {
  active: CabinTarget | null;
  reserve: boolean;
  open: (target: CabinTarget) => void;
};
export function Cabin({
  bus,
  taken = {},
  selected = [],
  on,
  onBaggage,
  list = false,
  edit,
}: {
  bus: Data;
  taken?: Data;
  selected?: number[];
  on?: (n: number) => void;
  onBaggage?: React.MouseEventHandler<HTMLButtonElement>;
  list?: boolean;
  edit?: Editing;
}) {
  function chair(n: number, i: number, row: number[], y: number) {
    if (edit) {
      const active = edit.active?.row === y && edit.active.column === i;
      const reserved = n > 0 && !bus.quota.includes(n);
      const Symbol = n === -2 ? DoorOpen : n === -1 ? MoveVertical : Plus;
      const label =
        n > 0
          ? "Место " + n + (bus.quota.includes(n) ? "" : " · резерв")
          : n === -1
            ? "Проход"
            : n === -2
              ? "Дверь"
              : "Пусто";
      return (
        <button
          key={i}
          type="button"
          aria-label={
            label + ", ряд " + (y + 1) + (n <= 0 ? ", позиция " + (i + 1) : "")
          }
          aria-haspopup={edit.reserve ? undefined : "dialog"}
          aria-expanded={edit.reserve ? undefined : active}
          aria-pressed={edit.reserve && n > 0 ? reserved : undefined}
          disabled={edit.reserve && n <= 0}
          className={
            "chair " +
            (active
              ? "selected"
              : n <= 0
                ? "empty-cell"
                : reserved
                  ? "offline"
                  : "free")
          }
          onClick={(e) =>
            edit.open({ row: y, column: i, anchor: e.currentTarget })
          }
        >
          {n > 0 ? n : <Symbol className="cell-symbol" aria-hidden size={18} />}
          {reserved && <Ban aria-hidden size={12} />}
        </button>
      );
    }
    if (n <= 0)
      return (
        <span key={i} className="gap">
          {n === -2 ? "Дверь" : ""}
        </span>
      );
    const status = selected.includes(n) ? "selected" : taken[n] || "free";
    const [label, Icon] = types[status];
    const desc = i === 0 || i === row.length - 1 ? "у окна" : "у прохода";
    return (
      <button
        type="button"
        className={"chair " + status}
        key={i}
        aria-label={"Место " + n + ", " + desc + ", " + label}
        aria-pressed={status === "selected"}
        disabled={!on || !!taken[n]}
        onClick={() => on?.(n)}
      >
        {n}
        {Icon && <Icon size={14} />}
        {list && (
          <small>
            {desc} · {label}
          </small>
        )}
      </button>
    );
  }
  const trunk = (
    <img
      className="bus-cap"
      src={busRear}
      width="632"
      height="209"
      alt="Багажник"
    />
  );
  return (
    <div className="center">
      <div
        data-sheet-area={edit ? "" : undefined}
        className={list ? "seatlist" : edit ? "cabin editable" : "cabin"}
      >
        {!list && (
          <img
            className="bus-cap"
            src={busFront}
            width="632"
            height="418"
            alt="Вперёд · Дверь справа"
          />
        )}
        {bus.rows.map((r: number[], i: number) => (
          <div
            className="seatrow"
            key={i}
            data-columns={r.length}
            data-sheet-line={edit ? "" : undefined}
          >
            {edit && !edit.reserve && (
              <button
                type="button"
                className="row-handle"
                aria-label={"Ряд " + (i + 1)}
                aria-haspopup="dialog"
                aria-expanded={
                  edit.active?.row === i && edit.active.column === null
                }
                onClick={(e) =>
                  edit.open({ row: i, column: null, anchor: e.currentTarget })
                }
              >
                {i + 1}
                <EllipsisVertical size={16} aria-hidden />
              </button>
            )}
            {r.map((n, j) => chair(n, j, r, i))}
          </div>
        ))}
        {list ? (
          <small>
            Задний ряд · {bus.rows.at(-1).filter((n: number) => n > 0).length}{" "}
            {
              ["мест", "место", "места", "места", "места", "мест", "мест"][
                bus.rows.at(-1).filter((n: number) => n > 0).length
              ]
            }
          </small>
        ) : onBaggage ? (
          <button
            type="button"
            className="bus-trunk"
            aria-haspopup="dialog"
            onClick={onBaggage}
          >
            {trunk}
          </button>
        ) : (
          trunk
        )}
      </div>
      {!edit && (
        <div className="legend">
          {Object.entries(types).map(([k, [text, I]]) => (
            <span key={k}>
              <i className={k}>
                {I ? <I size={13} /> : <Armchair size={14} />}
              </i>
              {text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
