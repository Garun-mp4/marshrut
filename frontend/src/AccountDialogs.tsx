import { useContext, useState, type ReactNode } from "react";
import { BellRing, Clock3, Copy, UsersRound } from "lucide-react";
import { api, device, type Data } from "./net";
import { Field, Session, useAction, today, Wait, type useData } from "./ui";
import { ExamplePerson, PersonFields } from "./PassengerForm";
import { travellerDefaults, travellerErrors } from "./traveller";
import { phoneLabel } from "./profileTools";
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

const digits = (value: string) =>
  value.replace(/\D/g, "").replace(/^8(?=\d{10}$)/, "7");
function PhoneInput({
  label,
  value,
  on,
  disabled,
}: {
  label: string;
  value: string;
  on: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <Field
      label={label}
      type="tel"
      inputMode="tel"
      placeholder="+7 000 000-00-00"
      disabled={disabled}
      value={value}
      on={on}
    />
  );
}

export function PhoneChange({ close, saved }: DialogProps) {
  const u = useContext(Session),
    [number, set] = useState("");
  const phone = digits(number);
  const a = useAction({
    label: phoneLabel(u.phone) + " → " + phoneLabel(phone),
  });
  const [sending, send] = useState(false);
  const [error, fail] = useState("");
  const [codes, challenge] = useState<Data>();
  const [oldCode, old] = useState("");
  const [code, next] = useState("");
  async function request() {
    send(true);
    fail("");
    a.clearError();
    try {
      const x = await api("auth/challenges", { phone: u.phone, device });
      const y = await api("auth/challenges", { phone, device });
      challenge({ x, y });
    } catch (e) {
      fail(e instanceof Error ? e.message : "Не удалось получить коды");
    } finally {
      send(false);
    }
  }
  return (
    <Sheet
      title="Изменить номер"
      close={close}
      footer={
        codes ? (
          <Save
            busy={a.busy}
            disabled={!/^\d{6}$/.test(oldCode) || !/^\d{6}$/.test(code)}
            onClick={() =>
              a.run(
                "auth/change",
                { id: codes.y.id, old: codes.x.id, code, oldCode, device },
                () => saved("Номер телефона изменён"),
              )
            }
          >
            Подтвердить смену
          </Save>
        ) : (
          <Save
            busy={sending}
            disabled={!/^7\d{10}$/.test(phone) || phone === u.phone}
            onClick={request}
          >
            Получить два кода
          </Save>
        )
      }
    >
      <div className="account-phone">
        <small>Номер для входа</small>
        <strong>{phoneLabel(u.phone)}</strong>
      </div>
      {codes ? (
        <>
          <Field
            label={"Код для прежнего номера · демо " + codes.x.demo}
            inputMode="numeric"
            maxLength={6}
            value={oldCode}
            on={old}
          />
          <Field
            label={"Код для " + phoneLabel(phone) + " · демо " + codes.y.demo}
            inputMode="numeric"
            maxLength={6}
            value={code}
            on={next}
          />
          <button
            className="plain"
            disabled={a.busy}
            onClick={() => {
              challenge(undefined);
              old("");
              next("");
              a.clearError();
            }}
          >
            Вернуться к вводу номера
          </button>
        </>
      ) : (
        <>
          <PhoneInput
            label="Новый номер"
            value={number}
            disabled={sending}
            on={set}
          />
          {phone === u.phone && (
            <small>Этот номер уже используется для входа.</small>
          )}
        </>
      )}
      <small>
        Понадобится код с каждого номера. После смены номера другие сеансы
        завершатся.
      </small>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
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
  const [number, set] = useState("");
  const [link, show] = useState("");
  const [notice, say] = useState("");
  const phone = digits(number);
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
            disabled={!/^7\d{10}$/.test(phone)}
            onClick={() =>
              a.run(
                "companion",
                { phone },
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
            Передайте ссылку попутчику с номером {phoneLabel(phone)}. Она
            действует 24 часа.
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
          <PhoneInput
            label="Телефон взрослого"
            value={number}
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
