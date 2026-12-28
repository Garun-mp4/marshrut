import {
  useContext,
  useRef,
  useState,
  useLayoutEffect,
  type ReactNode,
} from "react";
import { ArrowRight, Check, UserRound, WandSparkles } from "lucide-react";
import { type Data } from "./net";
import { Session, today } from "./ui";
import {
  travellerDefaults,
  parseBirth,
  displayBirth,
  travellerErrors,
} from "./traveller";
import "./passengerForm.css";

function Switch({
  label,
  options,
  value,
  change,
  error,
}: {
  label: string;
  options: string[][];
  value: string;
  change: (v: string) => void;
  error?: string;
}) {
  return (
    <fieldset className="person-switch">
      <legend>{label}</legend>
      <div>
        {options.map(([id, text]) => (
          <label key={id}>
            <input
              type="radio"
              name={label}
              value={id}
              checked={value === id}
              aria-label={id === "Мужской" || id === "Женский" ? id : text}
              onChange={() => change(id)}
              aria-invalid={!!error}
              aria-describedby={error ? "error-gender" : undefined}
            />
            <span>{text}</span>
          </label>
        ))}
      </div>
      {error && <small id="error-gender">{error}</small>}
    </fieldset>
  );
}

type UpdatePerson = (patch: Data) => void;
export function ExamplePerson({ update }: { update: UpdatePerson }) {
  return (
    <button
      type="button"
      className="plain"
      onClick={() =>
        update({
          name: "Руслан Примеров",
          birth: "1995-02-01",
          type: "Паспорт",
          number: "DEMO-000",
          gender: "Мужской",
          country: "Россия",
        })
      }
    >
      <WandSparkles size={16} />
      Заполнить пример
    </button>
  );
}

export function PersonFields({
  p,
  update,
  error,
  touch,
}: {
  p: Data;
  update: UpdatePerson;
  error: (key: string) => string | undefined;
  touch: React.Dispatch<React.SetStateAction<string[]>>;
}) {
  function field(
    key: string,
    label: string,
    placeholder = "",
    options?: string[],
  ) {
    const message = error(key);
    const props = {
      value: key === "birth" ? displayBirth(p.birth) : (p[key] ?? ""),
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
        update({
          [key]: key === "birth" ? parseBirth(e.target.value) : e.target.value,
        }),
      onBlur: () =>
        touch((prev) => (prev.includes(key) ? prev : [...prev, key])),
      "aria-invalid": !!message,
      "aria-describedby": message ? "error-" + key : undefined,
      "aria-label": label,
      required: true,
    };
    return (
      <label className={"person-field person-" + key}>
        {label}
        {options ? (
          <select {...props}>
            {options.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        ) : (
          <input
            {...props}
            placeholder={placeholder}
            autoComplete="off"
            spellCheck={false}
            inputMode={key === "birth" ? "numeric" : "text"}
            maxLength={key === "birth" ? 10 : undefined}
          />
        )}
        {message && <small id={"error-" + key}>{message}</small>}
      </label>
    );
  }

  return (
    <div className="person-fields">
      {field("name", "Фамилия, имя, отчество (если есть)", "Как в документе")}
      {field("birth", "Дата рождения", "ДД.ММ.ГГГГ")}
      <Switch
        label="Пол"
        value={p.gender}
        options={[
          ["Мужской", "М"],
          ["Женский", "Ж"],
        ]}
        change={(gender) => update({ gender })}
        error={error("gender")}
      />
      {field("country", "Гражданство")}
      {field("type", "Документ", "", [
        "Паспорт",
        "Свидетельство о рождении",
        "Другой",
      ])}
      {field(
        "number",
        p.type === "Паспорт" ? "Серия и номер паспорта" : "Номер документа",
        p.type === "Паспорт" ? "Серия и номер" : "Как в документе",
      )}
    </div>
  );
}

export function PassengerForm({
  people,
  setPeople,
  invites,
  busy,
  review,
  children,
}: {
  people: Data[];
  setPeople: (people: Data[]) => void;
  invites: Data[];
  busy: boolean;
  review: (
    edit: (index?: number) => void,
    close: () => void,
    valid: boolean,
  ) => ReactNode;
  children: ReactNode;
}) {
  const { profile } = useContext(Session);
  const [checking, check] = useState(false);
  const [index, select] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [touched, touch] = useState<string[]>([]);
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const drafts = useRef(new Map<number, { me?: Data; other?: Data }>());
  const p = people[index];
  const day = today();
  const problems = people.map((person) => {
    const errors = travellerErrors(person, day);
    if (
      person.token &&
      !invites.some((g) => g.ready && g.token === person.token)
    )
      errors.token = "Приглашение недоступно. Выберите пассажира заново.";
    return errors;
  });
  const ready = problems.map((items) => !Object.keys(items).length);
  const next = ready.findIndex((done, i) => !done && i !== index);
  const isGroup = people.length > 1;
  const role = p.token || (p.self ? "me" : "other");
  const ownSeat = people.find(
    (person) => person.self && person.seat !== p.seat,
  );
  const choices = [
    ...(!ownSeat ? [["me", "Я"]] : []),
    ["other", "Другой пассажир"],
    ...invites
      .filter(
        (g) =>
          g.ready &&
          !people.some((person) => person !== p && person.token === g.token),
      )
      .map((g) => [g.token, "По приглашению · " + g.token.slice(-4)]),
  ];
  function replace(person: Data) {
    setPeople(people.map((old, i) => (i === index ? person : old)));
  }
  function update(patch: Data) {
    replace({ ...p, ...patch });
  }
  function choose(value: string) {
    const { seat } = p;
    const saved = drafts.current.get(seat) || {};
    if (!p.token) saved[p.self ? "me" : "other"] = p;
    drafts.current.set(seat, saved);
    if (value === "me")
      replace(
        saved.me ?? { ...travellerDefaults, ...profile, seat, self: true },
      );
    else if (value === "other")
      replace(saved.other ?? { ...travellerDefaults, seat, self: false });
    else replace({ seat, token: value, self: false });
    touch([]);
    setAttempted(false);
  }
  function error(key: string) {
    return attempted || touched.includes(key)
      ? problems[index][key]
      : undefined;
  }
  const jump = useRef<"error" | "person" | null>(null);
  function open(i: number) {
    if (i === index && !checking) return;
    jump.current = "person";
    select(i);
    setAttempted(false);
    touch([]);
  }
  useLayoutEffect(() => {
    if (!jump.current) return;
    const item =
      jump.current === "person"
        ? heading.current
        : form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    jump.current = null;
    item?.focus({ preventScroll: true });
    item?.scrollIntoView({
      block: item === heading.current ? "start" : "center",
    });
  });
  return (
    <>
      <form
        className="stack passenger-form"
        ref={form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || checking) return;
          if (!ready[index]) {
            jump.current = "error";
            setAttempted(true);
            touch([]);
          } else if (next >= 0) open(next);
          else check(true);
        }}
      >
        <section className="panel person-panel">
          <div className="row person-head">
            <h2 tabIndex={-1} ref={heading}>
              <UserRound size={20} />
              {isGroup
                ? "Пассажир " + (index + 1) + " из " + people.length
                : "Пассажир"}
            </h2>
            {!p.token && <ExamplePerson update={update} />}
          </div>
          {isGroup && (
            <div
              className="person-seats"
              role="group"
              aria-label="Пассажиры по местам"
            >
              {people.map((person, i) => (
                <button
                  type="button"
                  key={person.seat}
                  aria-label={
                    "Место " +
                    person.seat +
                    (ready[i] ? ", заполнено" : ", заполнить")
                  }
                  aria-pressed={i === index}
                  onClick={() => open(i)}
                >
                  № {person.seat}
                  {ready[i] && <Check size={16} />}
                </button>
              ))}
            </div>
          )}
          {(choices.length > 1 || p.token) && (
            <Switch
              label="Кто едет"
              value={role}
              options={choices}
              change={choose}
            />
          )}
          {problems[index].token ? (
            <small
              tabIndex={-1}
              aria-invalid="true"
              role="alert"
              id="error-token"
            >
              {problems[index].token}
            </small>
          ) : p.token ? (
            <p className="note">Данные попутчика получены по приглашению.</p>
          ) : (
            <>
              <PersonFields p={p} update={update} error={error} touch={touch} />
              <label className="tick">
                <input
                  type="checkbox"
                  checked={!!(p.self ? p.save : p.consent)}
                  aria-invalid={!!error("consent")}
                  aria-describedby={
                    error("consent") ? "error-consent" : undefined
                  }
                  onChange={(e) =>
                    update({ [p.self ? "save" : "consent"]: e.target.checked })
                  }
                />
                {p.self
                  ? "Сохранить мои данные в профиле"
                  : "Я получил разрешение или представляю ребёнка"}
              </label>
              {error("consent") && (
                <small id="error-consent">{error("consent")}</small>
              )}
            </>
          )}
          {next >= 0 && (
            <button type="submit" className="person-next" disabled={busy}>
              Далее · место № {people[next].seat}
              <ArrowRight size={17} />
            </button>
          )}
        </section>
        <section className="panel stack checkout-summary">
          {children}
          {next < 0 && (
            <button type="submit" disabled={busy}>
              Забронировать
            </button>
          )}
        </section>
      </form>
      {checking &&
        review(
          (i = index) => {
            open(i);
            check(false);
          },
          () => check(false),
          ready.every(Boolean) && !busy,
        )}
    </>
  );
}
