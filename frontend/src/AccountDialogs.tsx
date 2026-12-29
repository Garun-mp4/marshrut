import { useContext, useState, type ReactNode } from "react";
import { BellRing, Clock3, Copy, UsersRound } from "lucide-react";
import { type Data } from "./net";
import { Field, Session, useAction, today, Wait, type useData } from "./ui";
import { ExamplePerson, PersonFields } from "./PassengerForm";
import { travellerDefaults, travellerErrors } from "./traveller";
import { Switch } from "./ProfileControls";
import { Sheet } from "./TripDetails";

type DialogProps = { close: () => void; saved: (message: string) => void };

function Save({
  children,
  busy = false,
  disabled = false,
  onClick,
  danger = false,
}: {
  children: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      className={"account-save" + (danger ? " destructive" : "")}
      onClick={onClick}
      disabled={busy || disabled}
    >
      {busy ? "Подождите…" : children}
    </button>
  );
}

export function PassengerData({ close, saved }: DialogProps) {
  const { profile } = useContext(Session);
  const [p, set] = useState<Data>({ ...travellerDefaults, ...profile });
  const [touched, touch] = useState<string[]>([]);
  const [attempted, attempt] = useState(false);
  const [deleting, confirmDelete] = useState(false);
  const a = useAction();
  const errors = travellerErrors({ ...p, self: true }, today());
  const update = (patch: Data) => {
    set({ ...p, ...patch });
    a.clearError();
  };
  function save() {
    if (Object.keys(errors).length) {
      attempt(true);
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(".person-panel [aria-invalid=true]")
          ?.focus(),
      );
      return;
    }
    a.run("profile", { identity: p }, () =>
      saved("Данные пассажира сохранены"),
    );
  }
  if (deleting)
    return (
      <Sheet
        title="Удалить данные?"
        close={close}
        footer={
          <>
            <button
              className="soft"
              disabled={a.busy}
              onClick={() => {
                confirmDelete(false);
                a.clearError();
              }}
            >
              Отмена
            </button>
            <Save
              busy={a.busy}
              danger
              onClick={() =>
                a.run("profile", { identity: null }, () =>
                  saved("Данные пассажира удалены"),
                )
              }
            >
              Удалить
            </Save>
          </>
        }
      >
        <p>
          При следующем бронировании данные придётся ввести заново. Уже
          оформленные билеты останутся в «Моих поездках».
        </p>
        {a.feedback}
      </Sheet>
    );
  return (
    <Sheet
      title="Данные пассажира"
      close={close}
      footer={
        <Save busy={a.busy} onClick={save}>
          Сохранить
        </Save>
      }
    >
      <div className="person-panel">
        <div className="person-head row">
          <small>Для заполнения билетов</small>
          <ExamplePerson update={update} />
        </div>
        <PersonFields
          p={p}
          update={update}
          touch={touch}
          error={(key) =>
            attempted || touched.includes(key) ? errors[key] : undefined
          }
        />
        {a.feedback}
        {profile?.name && (
          <button
            className="plain account-danger"
            disabled={a.busy}
            onClick={() => {
              a.clearError();
              confirmDelete(true);
            }}
          >
            Удалить сохранённые данные
          </button>
        )}
      </div>
    </Sheet>
  );
}

export const reminders = [
  {
    key: "before",
    title: "Перед поездкой",
    hint: "За час до отправления",
    icon: Clock3,
  },
  {
    key: "exitSoon",
    title: "Скоро выход",
    hint: "За 15 минут до вашей остановки",
    icon: BellRing,
  },
  {
    key: "sms",
    title: "СМС о поездках",
    hint: "Копии в симуляторе, включая поездки по приглашению",
    icon: UsersRound,
  },
];
export const enabled = (prefs: Data, key: string) =>
  prefs?.[key] ?? key !== "sms";
export function TripReminders({ close, saved }: DialogProps) {
  const u = useContext(Session);
  const [prefs, set] = useState<Data>(u.prefs || {});
  const a = useAction();
  return (
    <Sheet
      title="Уведомления о поездках"
      close={close}
      footer={
        <Save
          busy={a.busy}
          onClick={() =>
            a.run("profile", { prefs }, () => saved("Уведомления сохранены"))
          }
        >
          Сохранить
        </Save>
      }
    >
      <div className="account-switches">
        {reminders
          .filter((x) => x.key !== "sms")
          .map(({ key, ...props }) => (
            <Switch
              key={key}
              {...props}
              value={enabled(prefs, key)}
              on={(value) => set({ ...prefs, [key]: value })}
            />
          ))}
      </div>
      <div className="stack" role="group" aria-label="СМС о поездках">
        <strong>СМС в симуляторе</strong>
        <div className="choices">
          {(["Только мои заказы", "Все поездки", "Отключить"] as const).map(
            (label, i) => {
              const value = [undefined, true, false][i];
              return (
                <button
                  key={label}
                  type="button"
                  className="soft"
                  aria-pressed={prefs.sms === value}
                  onClick={() => set({ ...prefs, sms: value })}
                >
                  {label}
                </button>
              );
            },
          )}
        </div>
        <small>
          «Все поездки» включает приглашения попутчиков. Изменения поездок
          всегда видны в ленте.
        </small>
      </div>
      {a.feedback}
    </Sheet>
  );
}

export function Companions({
  close,
  grants,
}: {
  close: () => void;
  grants?: Data[];
}) {
  const a = useAction();
  const [email, set] = useState("");
  const [link, show] = useState("");
  const [notice, say] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      say("Ссылка скопирована");
    } catch {
      say("Выделите ссылку и скопируйте её вручную.");
    }
  }
  return (
    <Sheet
      title="Попутчики"
      close={close}
      footer={
        link ? (
          <Save onClick={close}>Готово</Save>
        ) : (
          <Save
            busy={a.busy}
            disabled={!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)}
            onClick={() =>
              a.run(
                "companion",
                { email },
                (x) => show(location.origin + "/app/invite#" + x.token),
                "",
              )
            }
          >
            Создать одноразовую ссылку
          </Save>
        )
      }
    >
      {link ? (
        <>
          <p>
            Передайте ссылку попутчику с почтой {email}. Она действует 24 часа.
          </p>
          <label>
            Ссылка для приглашения
            <input
              readOnly
              value={link}
              onFocus={(e) => e.target.select()}
              onClick={(e) => e.currentTarget.select()}
            />
          </label>
          <button className="soft" onClick={copy}>
            <Copy size={17} />
            Скопировать ссылку
          </button>
          {notice && <small role="status">{notice}</small>}
        </>
      ) : (
        <>
          <h3>Пригласить попутчика</h3>
          <small>
            Попутчик сам заполнит данные по ссылке. При оформлении билета вы
            сможете выбрать его по номеру приглашения.
          </small>
          <Field
            type="email"
            label="Почта взрослого"
            value={email}
            disabled={a.busy}
            on={set}
          />
          {grants?.map((g) => (
            <div className="row account-grant" key={g.token}>
              <b>№ {g.token.slice(-4)}</b>
              <small>{g.ready ? "Можно выбрать" : "Ждём ответа"}</small>
            </div>
          ))}
        </>
      )}
      {a.feedback}
    </Sheet>
  );
}

function Appeal({ item }: { item: Data }) {
  const [text, edit] = useState(""),
    [open, toggle] = useState(false);
  const a = useAction();
  return (
    <article className="stack account-case">
      <b>
        {item.kind} · № {item.id}
      </b>
      {item.closed ? (
        <>
          <p>{item.detail.resolution || "Рассмотрено"}</p>
          {open ? (
            <>
              <label>
                Основание пересмотра
                <textarea
                  rows={3}
                  value={text}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              <button
                disabled={a.busy || !text.trim()}
                onClick={() =>
                  a.run(
                    "appeal",
                    { id: item.id, text: text.trim() },
                    () => {
                      toggle(false);
                      edit("");
                    },
                    "",
                  )
                }
              >
                Отправить
              </button>
            </>
          ) : (
            <button className="soft" onClick={() => toggle(true)}>
              Обжаловать
            </button>
          )}
        </>
      ) : (
        <small>На рассмотрении</small>
      )}
      {a.feedback}
    </article>
  );
}
export function Cases({
  close,
  query,
}: {
  close: () => void;
  query: ReturnType<typeof useData>;
}) {
  return (
    <Sheet title="Мои обращения" close={close}>
      {!query.data ? (
        <Wait q={query} />
      ) : query.data.cases.length ? (
        query.data.cases.map((x: Data) => <Appeal key={x.id} item={x} />)
      ) : (
        <p>Здесь появятся ваши обращения и ответы на них.</p>
      )}
    </Sheet>
  );
}
