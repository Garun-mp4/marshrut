import { Armchair, Check, LockKeyhole, Clock3, Ban } from "lucide-react";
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
export function Cabin({
  bus,
  taken = {},
  selected = [],
  on,
  onBaggage,
  list = false,
  edit,
}: any) {
  function chair(n: number, i: number, row: number[]) {
    if (edit) {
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
          aria-label={label + ", ряд " + (bus.rows.indexOf(row) + 1)}
          className={
            "chair " +
            (n <= 0 ? "empty-cell" : bus.quota.includes(n) ? "free" : "offline")
          }
          onClick={() => edit(bus.rows.indexOf(row), i)}
        >
          {n > 0 ? n : n === -2 ? "Дверь" : n === -1 ? "↕" : "+"}
          {n > 0 && !bus.quota.includes(n) && <Ban size={12} />}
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
        onClick={() => on(n)}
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
      <div className={list ? "seatlist" : edit ? "cabin editable" : "cabin"}>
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
          <div className="seatrow" key={i} data-columns={r.length}>
            {r.map((n, j) => chair(n, j, r))}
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
