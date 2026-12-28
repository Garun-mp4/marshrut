import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Armchair,
  CalendarPlus,
  ChevronRight,
  ChevronDown,
  Check,
  Search,
  BusFront,
  Luggage,
  Pencil,
  Eye,
} from "lucide-react";
import { jpeg } from "./DriverCard";
import { Sheet } from "./Sheet";
import { type Data } from "./net";
import { groupFleet, plate } from "./planning";
import { plural } from "./profileTools";
import { useData, localDate, time } from "./ui";
import "./fleet.css";

function FleetCard({
  versions,
  photos,
  carrier,
  editable,
  open,
  assignments,
  assign,
}: {
  versions: Data[];
  photos: Data;
  carrier: number;
  editable: boolean;
  open: (v: Data) => void;
  assignments: Data[];
  assign: boolean;
}) {
  const [selected, select] = useState<number>();
  const [sheet, show] = useState(false);
  const v = versions.find((x) => x.id === selected) ?? versions[0];
  const s = v.spec;
  const photo = photos?.[s.photo];
  const next = assignments.find((t) => t.vehicleId === v.id);
  return (
    <article className="panel fleet-card">
      <button className="fleet-summary" onClick={() => open(s)}>
        {photo ? (
          <img alt="" src={jpeg(photo)} />
        ) : (
          <span>
            <BusFront size={31} />
          </span>
        )}
        <span>
          <b>{s.name}</b>
          <small>
            <Armchair size={15} /> {s.count}{" "}
            {plural(s.count, ["место", "места", "мест"])} · {s.quota.length}{" "}
            онлайн
          </small>
          <small>
            <Luggage size={15} /> Багаж до {s.mass / 1000} кг
          </small>
        </span>
        <ChevronRight size={18} />
      </button>
      <div className="fleet-meta">
        {versions.length > 1 ? (
          <button
            className="plain"
            onClick={() => show(true)}
            aria-haspopup="dialog"
          >
            Версия № {v.id}
            <ChevronDown size={16} />
          </button>
        ) : (
          <small>Версия № {v.id}</small>
        )}
        {next && (
          <Link
            to={"/app/driver/" + next.id}
            aria-label={"Ближайший рейс № " + next.id}
          >
            {localDate(next.stops[0], next.delay)} ·{" "}
            {time(next.stops[0], next.delay)} <ChevronRight size={14} />
          </Link>
        )}
      </div>
      {assign && editable && (
        <div className="fleet-tools">
          <button className="plain" onClick={() => open(s)}>
            <Pencil size={16} />
            Изменить
          </button>
          <Link
            className="btn soft"
            state={{ fromCab: true }}
            to={
              "/app/driver/cab/schedule?carrier=" + carrier + "&vehicle=" + v.id
            }
          >
            <CalendarPlus size={17} />В график
          </Link>
        </div>
      )}
      {sheet && (
        <Sheet title="Версии автобуса" close={() => show(false)}>
          <small>
            Рейсы сохраняют схему и условия выбранной при публикации версии.
          </small>
          {versions.map((x) => (
            <button
              className="work-link"
              key={x.id}
              aria-pressed={x.id === v.id}
              onClick={() => {
                select(x.id);
                show(false);
              }}
            >
              <span className="grow">
                {x.spec.name} · № {x.id}
                <small>
                  {x.spec.count} мест · {x.spec.quota.length} онлайн ·{" "}
                  {x.spec.mass / 1000} кг
                </small>
                <small>
                  {x.spec.payments || "Оплата по условиям компании"}
                </small>
              </span>
              {x.id === v.id && <Check />}
            </button>
          ))}
        </Sheet>
      )}
    </article>
  );
}

export function FleetList({
  d,
  c,
  editable,
  open,
  assign,
  add,
}: {
  d: Data;
  c: number;
  editable: boolean;
  open: (v: Data) => void;
  assign: boolean;
  add: () => void;
}) {
  const [query, find] = useState("");
  const q = useData("driver", 30000);
  const rides: Data[] = Array.isArray(q.data)
    ? q.data.filter((t) => t.company === c)
    : [];
  const all = groupFleet(d.vehicles);
  const match = query.toLowerCase().replace(/\s/g, "");
  const groups = all.filter((versions) =>
    versions.some((v) =>
      v.spec.name.toLowerCase().replace(/\s/g, "").includes(match),
    ),
  );
  return (
    <>
      <div className="fleet-heading">
        <div>
          <h2>{editable ? "Автопарк" : "Назначенные машины"}</h2>
          <small>
            {all.length} {plural(all.length, ["машина", "машины", "машин"])} ·{" "}
            {d.vehicles.length}{" "}
            {plural(d.vehicles.length, ["версия", "версии", "версий"])}
          </small>
        </div>
        {editable && (
          <button onClick={add}>
            <BusFront size={18} />
            Добавить автобус
          </button>
        )}
      </div>
      {all.length > 1 && (
        <label className="plan-find fleet-find">
          <Search size={19} />
          <input
            type="search"
            aria-label="Найти машину"
            placeholder="Модель или госномер"
            value={query}
            onChange={(e) => find(e.target.value)}
          />
        </label>
      )}
      {!editable && (
        <small>
          <Eye size={16} /> Доступен просмотр. Условия и схему салона меняет
          диспетчер.
        </small>
      )}
      {groups.map((versions) => (
        <FleetCard
          key={plate(versions[0].spec) || versions[0].id}
          {...{
            versions,
            photos: d.photos,
            carrier: c,
            editable,
            open,
            assignments: rides,
            assign,
          }}
        />
      ))}
      {!groups.length && (
        <div className="panel stack">
          <h3>{all.length ? "Машин не найдено" : "Пока нет машин"}</h3>
          {all.length ? (
            <button className="soft" onClick={() => find("")}>
              Сбросить поиск
            </button>
          ) : (
            <p>
              {editable
                ? "Выберите модель, настройте места и условия бронирования. Готовую версию можно сразу добавить в график."
                : "Когда диспетчер назначит машину, она появится здесь."}
            </p>
          )}
        </div>
      )}
      {editable && groups.length > 0 && (
        <small>
          Изменения сохраняются как новая версия. Условия уже опубликованных
          рейсов останутся прежними.
        </small>
      )}
    </>
  );
}
