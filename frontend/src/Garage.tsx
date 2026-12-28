import { readDraft, writeDraft } from "./drafts";
import { FleetList } from "./FleetList";
import { useDecision } from "./Decision";
import { useEffect, useRef, useState, useImperativeHandle } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Plus,
  ChevronRight,
  Undo2,
  X,
  BusFront,
} from "lucide-react";
import { Cabin, Field, Tick, useAction, rub } from "./ui";
import { type Data } from "./net";
import { PhotoInput, jpeg } from "./DriverCard";
import { layout, makes, templates, reconcile } from "./catalog";

function Editor({ s, change }: any) {
  const decide = useDecision();
  const [cell, C] = useState<number[]>([]),
    [history, H] = useState<Data[]>([]),
    [preview, P] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const [i, j] = cell,
    rows: number[][] = s.rows,
    n = rows[i]?.[j];
  function apply(x: Data) {
    H([...history.slice(-24), s]);
    change(x);
    modal.current?.close();
  }
  function update(next: number[][]) {
    apply(reconcile(next, s.quota));
  }
  function move(delta: number) {
    const r = rows.slice();
    [r[i], r[i + delta]] = [r[i + delta], r[i]];
    update(r);
  }
  return (
    <div className="stack">
      <div className="row">
        <b>
          {s.count} мест · {s.quota.length} онлайн
        </b>
        <button
          className="plain"
          disabled={!history.length}
          onClick={() => {
            change(history.at(-1));
            H(history.slice(0, -1));
          }}
        >
          <Undo2 size={17} />
          Отменить
        </button>
      </div>
      <div className="seg">
        {["Изменить", "Вид пассажира"].map((l, k) => (
          <button key={l} aria-pressed={preview === !!k} onClick={() => P(!!k)}>
            {l}
          </button>
        ))}
      </div>
      {!preview && (
        <small>
          Нажмите кресло или проход. Можно заменить элемент, зарезервировать
          место или передвинуть ряд. Номера обновятся автоматически.
        </small>
      )}
      <div className="builder">
        <Cabin
          bus={s}
          taken={Object.fromEntries(
            rows
              .flat()
              .filter((x) => x > 0 && !s.quota.includes(x))
              .map((x) => [x, "offline"]),
          )}
          edit={
            preview
              ? null
              : (a: number, b: number) => {
                  C([a, b]);
                  modal.current?.showModal();
                }
          }
        />
      </div>
      {!preview && (
        <button
          className="soft"
          onClick={() => {
            C([rows.length, 0]);
            modal.current?.showModal();
          }}
        >
          <Plus size={18} />
          Добавить ряд
        </button>
      )}
      <dialog
        aria-label="Редактор ряда"
        className="cell-sheet"
        ref={modal}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            const rect = e.currentTarget.getBoundingClientRect();
            if (
              e.clientX < rect.left ||
              e.clientX > rect.right ||
              e.clientY < rect.top ||
              e.clientY > rect.bottom
            )
              e.currentTarget.close();
          }
        }}
      >
        <div className="stack">
          <div className="row">
            <h3>
              Ряд {i + 1}
              {n > 0 ? " · место " + n : ""}
            </h3>
            <button
              aria-label="Закрыть"
              className="soft"
              onClick={() => modal.current?.close()}
            >
              <X size={18} />
            </button>
          </div>
          {n != null && (
            <>
              {n > 0 && (
                <button
                  className="soft"
                  onClick={() =>
                    apply({
                      quota: s.quota.includes(n)
                        ? s.quota.filter((v: number) => v !== n)
                        : [...s.quota, n],
                    })
                  }
                >
                  {s.quota.includes(n)
                    ? "Оставить только перевозчику"
                    : "Открыть для пассажиров"}
                </button>
              )}
              <b>На этом месте</b>
              <div className="work-grid">
                {["Кресло", "Проход", "Дверь", "Пусто"].map((l, k) => (
                  <button
                    key={l}
                    className="soft"
                    disabled={k === 0 ? n > 0 : n === [1000, -1, -2, 0][k]}
                    onClick={() =>
                      update(
                        rows.map((r, y) =>
                          y === i
                            ? r.map((x, z) =>
                                z === j ? [1000, -1, -2, 0][k] : x,
                              )
                            : r,
                        ),
                      )
                    }
                  >
                    {l}
                  </button>
                ))}
              </div>
              <div className="actions">
                <button
                  aria-label="Переместить ряд вверх"
                  disabled={i === 0}
                  onClick={() => move(-1)}
                >
                  <ArrowUp size={16} />
                  Ряд
                </button>
                <button
                  aria-label="Переместить ряд вниз"
                  disabled={i === rows.length - 1}
                  onClick={() => move(1)}
                >
                  <ArrowDown size={16} />
                  Ряд
                </button>
                <button
                  disabled={rows.length === 1}
                  className="plain"
                  onClick={async () => {
                    if (
                      await decide({
                        title: "Удалить ряд № " + (i + 1) + "?",
                        message:
                          "Схема салона и номера мест будут пересчитаны.",
                        accept: "Удалить ряд",
                        danger: true,
                      })
                    )
                      update(rows.filter((_, k) => k !== i));
                  }}
                >
                  Удалить ряд
                </button>
              </div>
            </>
          )}
          <b>{n == null ? "Добавить ряд" : "Заменить ряд"}</b>
          <div className="work-grid">
            {Object.entries(templates).map(([label, row]) => (
              <button
                key={label}
                className="soft"
                onClick={() => {
                  const r = rows.slice();
                  r[i] = row.map((x) => (x > 0 ? 1000 : x));
                  update(r);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <small>
            Новые кресла доступны онлайн. После замены ряда проверьте резерв.
          </small>
        </div>
      </dialog>
    </div>
  );
}
function Catalog({ pick }: any) {
  const [brand, B] = useState("Volkswagen"),
    [query, Q] = useState("");
  return (
    <div className="stack">
      <Field
        label="Поиск модели"
        placeholder="Например, Sprinter"
        value={query}
        on={Q}
      />
      {!query && (
        <Field
          label="Марка"
          options={Object.keys(makes)}
          value={brand}
          on={B}
        />
      )}
      <small>
        Примерные схемы без места водителя. Сверьте число мест и расположение с
        вашей машиной.
      </small>
      {Object.entries(makes).flatMap(([make, models]) =>
        Object.entries(models)
          .filter(([model]) =>
            query
              ? (make + " " + model)
                  .toLowerCase()
                  .includes(query.trim().toLowerCase())
              : brand === make,
          )
          .map(([model, count]) => (
            <button
              className="work-link"
              key={model}
              onClick={() =>
                pick(make === "Другие" ? model : make + " " + model, count)
              }
            >
              <div className="mini-layout" aria-hidden>
                {layout(count).map((row, i) => (
                  <div key={i}>
                    {row.map((n, j) => (
                      <i key={j} style={{ opacity: n > 0 ? 1 : 0 }} />
                    ))}
                  </div>
                ))}
              </div>
              <span className="grow">
                {model}
                <small>
                  {make} · {count} мест
                </small>
              </span>
              <ChevronRight size={18} />
            </button>
          )),
      )}
      {query &&
        !Object.entries(makes).some(([key, items]) =>
          Object.keys(items).some((model) =>
            (key + " " + model)
              .toLowerCase()
              .includes(query.trim().toLowerCase()),
          ),
        ) && <p role="status">Модель не найдена. Можно создать свою схему.</p>}
      <button className="soft" onClick={() => pick("", 7)}>
        Создать свою схему
      </button>
    </div>
  );
}
export function Garage({
  d,
  c,
  editable = true,
  start = 1,
  driver = false,
  backRef,
}: any) {
  const [uploading, busyUpload] = useState(false);
  const draftKey = "garage:" + c + ":" + driver;
  const [warning, warn] = useState(false);
  const [draft, D] = useState<Data | null>(() => {
    const saved = driver ? readDraft<Data>(draftKey) : null;
    return Array.isArray(saved?.s?.rows) &&
      Array.isArray(saved?.s?.quota) &&
      saved?.step >= 1 &&
      saved?.step <= 6
      ? saved
      : null;
  });
  const decide = useDecision();
  const action = useAction(),
    [path, setPath] = useState<number[]>([]),
    [dirty, setDirty] = useState(false),
    [s, S] = useState<Data>({}),
    [image, I] = useState(""),
    [saved, V] = useState(0);
  const step = path.at(-1) ?? -1;
  function back() {
    if (!uploading && !action.busy) setPath(path.slice(0, -1));
  }
  useImperativeHandle(backRef, () => (step >= 0 ? back : null));
  useEffect(() => {
    if (!driver || !editable || !dirty || step <= 0) return;
    const next = { s, step, image, path };
    D(next);
    warn(!writeDraft(draftKey, next));
  }, [driver, editable, dirty, step, s, image, draftKey, path]);
  function clearDraft() {
    warn(!writeDraft(draftKey, null));
    D(null);
  }
  const edit = (x: Data) => {
    setDirty(true);
    S((prev) => ({ ...prev, ...x }));
  };
  const steps = [
    "Выберите модель",
    "Ваша машина",
    "Схема салона",
    "Багаж и тариф",
    "Бронирование",
    "Оплата",
    "Проверка",
  ];
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (driver) window.scrollTo(0, 0);
    else if (step >= 0) top.current?.scrollIntoView({ block: "start" });
  }, [step, driver]);
  async function open(v: Data) {
    if (
      draft &&
      editable &&
      !(await decide({
        title: "Открыть другую версию?",
        message: "При редактировании она заменит черновик.",
        detail: v.name,
        accept: "Открыть",
        cancel: "Остаться",
      }))
    )
      return;
    const [model, plate] = v.name.split(" · ");
    S({
      ...v,
      model: v.model || model,
      plate: v.plate || plate || "",
      limit: v.limit || 16,
      cutoff: v.cutoff || 0,
      cancelMinutes: v.cancelMinutes || 0,
      payments: v.payments || "",
    });
    I(d.photos?.[v.photo] || "");
    setDirty(false);
    setPath([editable && !v.plate && !plate ? 1 : start]);
  }
  async function pick(model: string, count: number) {
    if (
      draft &&
      !(await decide({
        title: "Заменить черновик?",
        message: "Вместо текущего черновика будет выбрана новая модель.",
        detail: model,
        accept: "Заменить",
        danger: true,
      }))
    )
      return;
    const rows = layout(count);
    S({
      model: model === "Своя модель" ? "" : model,
      plate: "",
      features: "",
      rows,
      count,
      quota: rows.flat().filter((x) => x > 0),
      units: 10,
      mass: 100000,
      bagPrice: 15000,
      limit: Math.min(count, 8),
      cutoff: 0,
      cancelMinutes: 0,
      payments: "",
    });
    I("");
    setDirty(true);
    setPath([0, 1]);
  }
  const valid =
    step === 1
      ? s.model.trim() && s.plate.trim()
      : step === 2
        ? s.count > 0 &&
          s.count <= 80 &&
          s.rows.every((r: number[]) => r.some((x) => x !== 0))
        : step === 3
          ? [s.units, s.mass, s.bagPrice].every(
              (v) => Number.isInteger(v) && v >= 0 && v <= 10000000,
            )
          : true;
  const extras = [
    "Кондиционер",
    "USB",
    "Wi-Fi",
    "Откидные спинки",
    "Розетки",
    "Детское кресло",
  ];
  const features = (s.features || "").split(" · ").filter(Boolean);
  return (
    <div
      className={
        driver && step < 0
          ? "stack fleet-home"
          : driver
            ? "panel stack fleet-edit"
            : "panel stack"
      }
      ref={top}
    >
      {warning && (
        <p role="alert">
          Не удалось сохранить черновик. Завершите настройку до закрытия
          страницы.
        </p>
      )}
      {step < 0 ? (
        <>
          {!driver && <h2>Автопарк</h2>}
          {draft && editable && (
            <div className="inset stack fleet-resume">
              <strong>Черновик · {draft.s.model}</strong>
              <small>{steps[draft.step]}</small>
              <button
                onClick={() => {
                  S(draft.s);
                  I(draft.image);
                  setDirty(true);
                  setPath(draft.path || [draft.step]);
                }}
              >
                Продолжить настройку
              </button>
              <button
                className="plain"
                onClick={async () => {
                  if (
                    await decide({
                      title: "Удалить черновик?",
                      message: "Несохранённые настройки машины будут потеряны.",
                      detail: draft.s.model,
                      accept: "Удалить",
                      danger: true,
                    })
                  )
                    clearDraft();
                }}
              >
                Удалить черновик
              </button>
            </div>
          )}
          {saved > 0 &&
            (driver ? (
              <Link
                className="note saved-vehicle"
                state={{ fromCab: true }}
                to={
                  "/app/driver/cab/schedule?carrier=" + c + "&vehicle=" + saved
                }
              >
                Версия № {saved} сохранена.{" "}
                <span className="action-text">Назначить на выезд →</span>
              </Link>
            ) : (
              <div className="note">Версия № {saved} сохранена.</div>
            ))}
          {driver ? (
            <FleetList
              {...{ d, c, editable, open }}
              assign={start === 1}
              add={() => setPath([0])}
            />
          ) : (
            <>
              {editable ? (
                <>
                  <small>
                    Выберите основу для новой версии. Уже опубликованные рейсы
                    останутся без изменений.
                  </small>
                  <button onClick={() => setPath([0])}>
                    <Plus />
                    Добавить автобус
                  </button>
                </>
              ) : (
                <small>
                  Парк и условия меняет диспетчер. Для редактирования нужен
                  доступ от владельца.
                </small>
              )}
              {[...d.vehicles]
                .sort((a, b) => b.id - a.id)
                .map((v: Data) => (
                  <button
                    className="work-link"
                    key={v.id}
                    onClick={() => open(v.spec)}
                  >
                    {d.photos?.[v.spec.photo] ? (
                      <img src={jpeg(d.photos[v.spec.photo])} alt="" />
                    ) : (
                      <BusFront />
                    )}
                    <span className="grow">
                      {v.spec.name}
                      <small>
                        Версия {v.id} · {v.spec.count} мест ·{" "}
                        {v.spec.quota.length} онлайн
                      </small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
              {!d.vehicles.length && <p>Пока нет машин</p>}
            </>
          )}
        </>
      ) : (
        <>
          <div className="row">
            {!driver && (
              <button
                className="round"
                type="button"
                onClick={back}
                aria-label="Назад"
                title="Назад"
              >
                <ArrowLeft size={22} aria-hidden />
              </button>
            )}
            <small>
              {step === 0
                ? "Каталог"
                : (driver && editable ? "Шаг " + step + " из 6 · " : "") +
                  s.model}
            </small>
            <button
              className="plain"
              disabled={uploading || action.busy}
              onClick={async () => {
                if (
                  step === 0 ||
                  !dirty ||
                  !editable ||
                  (await decide({
                    title: "Закрыть без сохранения?",
                    message: "Изменения в настройках машины будут потеряны.",
                    accept: "Закрыть",
                    cancel: "Остаться",
                    danger: true,
                  }))
                ) {
                  if (step > 0 && dirty) clearDraft();
                  setPath([]);
                }
              }}
            >
              Закрыть
            </button>
          </div>
          {step === 0 ? (
            <Catalog pick={pick} />
          ) : !editable ? (
            <>
              <h2>{s.name}</h2>
              <p>{s.features}</p>
              <small>
                До {s.limit} мест в заказе. Бронь ·{" "}
                {s.cutoff ? "за " + s.cutoff + " мин" : "до отправления"}.
                Отмена ·{" "}
                {s.cancelMinutes
                  ? "за " + s.cancelMinutes + " мин"
                  : "до посадки"}
                .
              </small>
              <p>
                {rub(s.bagPrice)} за единицу багажа · {s.mass / 1000} кг
              </p>
              <p>{s.payments || "Оплата по условиям компании"}</p>
              <Cabin
                bus={s}
                taken={Object.fromEntries(
                  s.rows
                    .flat()
                    .filter((x: number) => x > 0 && !s.quota.includes(x))
                    .map((x: number) => [x, "offline"]),
                )}
              />
            </>
          ) : (
            <>
              {driver ? (
                <div
                  className="fleet-progress"
                  aria-label={"Шаг " + step + " из 6"}
                >
                  {steps.slice(1).map((name, i) => (
                    <span key={name} className={step > i ? "on" : ""} />
                  ))}
                </div>
              ) : (
                <progress max={6} value={step} />
              )}
              <h2>{steps[step]}</h2>
              {step === 1 && (
                <>
                  <Field
                    label="Модель"
                    value={s.model}
                    maxLength={70}
                    on={(model: string) => edit({ model })}
                  />
                  <Field
                    label="Госномер"
                    placeholder="М100РТ 30"
                    value={s.plate}
                    maxLength={18}
                    on={(plate: string) => edit({ plate: plate.toUpperCase() })}
                  />
                  <PhotoInput
                    uploading={busyUpload}
                    label="Фото автобуса"
                    carrier={c}
                    image={image}
                    on={(photo: string, data: string) => {
                      I(data);
                      edit({ photo });
                    }}
                  />
                  <h3>Оснащение</h3>
                  <div className="work-grid">
                    {extras.map((x) => (
                      <Tick
                        key={x}
                        value={features.includes(x)}
                        on={(on: boolean) =>
                          edit({
                            features: (on
                              ? [...features, x]
                              : features.filter((f: string) => x !== f)
                            ).join(" · "),
                          })
                        }
                      >
                        {x}
                      </Tick>
                    ))}
                  </div>
                  <button
                    className="plain"
                    disabled={uploading}
                    onClick={() => setPath([...path, 0])}
                  >
                    Другая модель
                  </button>
                </>
              )}
              {step === 2 && <Editor s={s} change={edit} />}
              {step === 3 && (
                <>
                  <div className="fleet-luggage">
                    <Field
                      label="Мест для багажа"
                      type="number"
                      min={0}
                      value={s.units}
                      on={(units: number) => edit({ units })}
                    />
                    <Field
                      label="Общая масса, кг"
                      type="number"
                      min={0}
                      value={s.mass / 1000}
                      on={(n: number) => edit({ mass: Math.round(n * 1000) })}
                    />
                    <Field
                      label="За единицу багажа, ₽"
                      type="number"
                      min={0}
                      value={s.bagPrice / 100}
                      on={(n: number) =>
                        edit({ bagPrice: Math.round(n * 100) })
                      }
                    />
                  </div>
                  <small>
                    Большой чемодан занимает две единицы. Проезд по участкам
                    задаётся в расписании.
                  </small>
                </>
              )}
              {step === 4 && (
                <>
                  <Field
                    label="Максимум мест в онлайн-заказе"
                    options={Array.from({ length: 16 }, (_, i) => i + 1)}
                    value={s.limit}
                    on={(v: string) => edit({ limit: +v })}
                  />
                  {["cutoff", "cancelMinutes"].map((k, i) => (
                    <Field
                      key={k}
                      label={
                        i
                          ? "Самостоятельная отмена"
                          : "Закрывать онлайн-бронирование"
                      }
                      options={[
                        [0, i ? "До посадки" : "До отправления"],
                        ...[15, 30, 60, 120].map((v) => [
                          v,
                          "За " + v + " мин",
                        ]),
                      ]}
                      value={s[k]}
                      on={(v: string) => edit({ [k]: +v })}
                    />
                  ))}
                  <small>
                    Резерв только для перевозчика · {s.count - s.quota.length}.
                    Для изменения нажмите кресло в схеме салона.
                  </small>
                  <button
                    className="soft"
                    onClick={() => setPath([...path, 2])}
                  >
                    Изменить резерв
                  </button>
                </>
              )}
              {step === 5 &&
                ["", "Наличные", "Карта", "Наличные или карта"].map((v) => (
                  <label key={v} className="tick">
                    <input
                      type="radio"
                      name="payment"
                      checked={s.payments === v}
                      onChange={() => edit({ payments: v })}
                    />
                    {v || "По условиям компании"}
                  </label>
                ))}
              {step === 6 && (
                <>
                  {image && (
                    <img
                      src={jpeg(image)}
                      className="work-photo"
                      alt="Фотография автобуса"
                    />
                  )}
                  <h3>
                    {s.model} · {s.plate}
                  </h3>
                  <p>{s.features}</p>
                  <p>
                    {s.count} мест · {s.quota.length} онлайн · до {s.limit} на
                    заказ
                  </p>
                  <p>
                    {s.units} ед. багажа · {s.mass / 1000} кг ·{" "}
                    {rub(s.bagPrice)} за единицу
                  </p>
                  <p>{s.payments || "По условиям компании"}</p>
                  <small>
                    Бронь ·{" "}
                    {s.cutoff ? "за " + s.cutoff + " мин" : "до отправления"}.
                    Отмена ·{" "}
                    {s.cancelMinutes
                      ? "за " + s.cancelMinutes + " мин"
                      : "до посадки"}
                    .
                  </small>
                </>
              )}
              {!valid && (
                <small role="alert">
                  {step === 1
                    ? "Укажите модель и номер"
                    : step === 2
                      ? "Проверьте пустые ряды и вместимость (1–80 мест)"
                      : "Проверьте значения багажа"}
                </small>
              )}
              {action.feedback}
              <div className="actions work-next">
                {step > 1 && (
                  <button
                    className="soft"
                    disabled={action.busy}
                    onClick={back}
                  >
                    Назад
                  </button>
                )}
                <button
                  disabled={!valid || action.busy || uploading}
                  onClick={() =>
                    step < 6
                      ? setPath([...path, step + 1])
                      : action.run(
                          "company/vehicle",
                          {
                            carrier: c,
                            spec: {
                              ...s,
                              name: s.model.trim() + " · " + s.plate.trim(),
                            },
                          },
                          (x) => {
                            clearDraft();
                            V(x.id);
                            setPath([]);
                            window.scrollTo(0, 0);
                          },
                          "",
                        )
                  }
                >
                  {step === 6 ? "Сохранить версию" : "Далее"}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
