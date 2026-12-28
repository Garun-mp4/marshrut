import { useState, useContext } from "react";
import { Link } from "react-router-dom";
import {
  useData,
  Session,
  Title,
  Field,
  Tick,
  useAction,
  Identity,
  blank,
  logout,
} from "./ui";
import { type Data, device } from "./net";
import { CurrentTrip } from "./CurrentTrip";
export function Account({ mode }: any) {
  const u = useContext(Session),
    a = useAction(),
    [p, P] = useState({ ...blank, ...u.profile }),
    [prefs, F] = useState<Data>(u.prefs || {}),
    [name, N] = useState(""),
    [details, D] = useState(""),
    [url, U] = useState(""),
    q = useData("personal");
  return (
    <div className="narrow stack">
      <Title back="/app">
        {mode === "business"
          ? "Перевозчикам"
          : mode === "invite"
            ? "Приглашение"
            : "Мой профиль"}
      </Title>
      {mode === "profile" && <CurrentTrip />}
      <div className="panel stack">
        <h2>{u.name}</h2>
        {u.roles?.map((r: Data) => (
          <Link
            key={r.role + r.carrier_id}
            to={
              r.role === "driver"
                ? "/app/driver/cab/profile?carrier=" + r.carrier_id
                : "/app/company/" + r.carrier_id
            }
          >
            {r.carrier__name} ·{" "}
            {r.role === "owner"
              ? "Управление"
              : r.role === "driver"
                ? "Водитель"
                : "Диспетчерская"}{" "}
            →
          </Link>
        ))}
        {u.admin && <Link to="/app/admin">Платформа →</Link>}
        <button className="plain" onClick={logout}>
          Выйти
        </button>
      </div>
      <div className="panel stack">
        {mode === "business" ? (
          <>
            <h2>Подключить компанию</h2>
            <p>
              После проверки заявки откроется кабинет владельца. Для демо
              используйте вымышленную организацию.
            </p>
            <Field label="Название" value={name} on={N} />
            <Field
              label="Сведения о перевозчике и маршруте"
              value={details}
              on={D}
            />
            <button
              disabled={!details || !name}
              onClick={() =>
                a.run(
                  "apply",
                  { name, details },
                  undefined,
                  "Заявка на проверке",
                )
              }
            >
              Отправить заявку
            </button>
          </>
        ) : mode === "invite" ? (
          <>
            <p>
              Войдите с номера, на который получили приглашение. Для участия в
              поездке заполните данные. Сотрудникам достаточно принять
              приглашение.
            </p>
            <details>
              <summary>Данные попутчика</summary>
              <Identity p={p} set={P} />
            </details>
            <button
              onClick={() =>
                a.run(
                  "accept",
                  { token: location.hash.slice(1), identity: p },
                  undefined,
                  "Приглашение принято",
                )
              }
            >
              Принять приглашение
            </button>
          </>
        ) : (
          <>
            <NewPhone />
            <h2>Данные пассажира</h2>
            <Identity p={p} set={P} />
            <h3>Уведомления</h3>
            {["before", "exitSoon", "sms"].map((k, i) => (
              <Tick
                key={k}
                value={prefs[k] ?? i !== 2}
                on={(v: boolean) => F({ ...prefs, [k]: v })}
              >
                {
                  [
                    "За час до поездки",
                    "За 15 минут до выхода",
                    "О моих поездках с попутчиками",
                  ][i]
                }
              </Tick>
            ))}
            <button
              onClick={() =>
                a.run("profile", { prefs, identity: p.name ? p : undefined })
              }
            >
              Сохранить
            </button>
            <button
              className="plain"
              onClick={() =>
                a.run("profile", { identity: null }, () => P({ ...blank }))
              }
            >
              Удалить сохранённые данные
            </button>
            <h3>Пригласить попутчика</h3>
            <Field label="Телефон взрослого" value={name} on={N} />
            <button
              className="soft"
              onClick={() =>
                a.run("companion", { phone: name }, (x) =>
                  U(location.origin + "/app/invite#" + x.token),
                )
              }
            >
              Создать одноразовую ссылку
            </button>
            {url && <p>{url}</p>}
            {q.data?.cases?.map((x: Data) => (
              <div key={x.id}>
                {x.kind} · {x.closed ? x.detail.resolution : "Проверяем"}
                {x.closed && (
                  <button
                    onClick={() => {
                      const text = prompt("Основание пересмотра");
                      if (text) a.run("appeal", { id: x.id, text });
                    }}
                  >
                    Обжаловать
                  </button>
                )}
              </div>
            ))}
          </>
        )}
        {a.feedback}
      </div>
    </div>
  );
}
export function NewPhone() {
  const u = useContext(Session),
    a = useAction(),
    [phone, P] = useState(""),
    [codes, C] = useState<Data>(),
    [old, O] = useState(""),
    [code, N] = useState("");
  return (
    <details>
      <summary>Изменить номер</summary>
      <div className="stack">
        <Field
          label="Новый номер"
          type="tel"
          value={phone}
          on={(v: string) => {
            P(v);
            C(undefined);
          }}
        />
        <button
          className="soft"
          onClick={() =>
            a.run(
              "auth/challenges",
              { phone: u.phone, device },
              (x) =>
                setTimeout(
                  () =>
                    a.run(
                      "auth/challenges",
                      { phone, device },
                      (y) => C({ x, y }),
                      "",
                    ),
                  0,
                ),
              "",
            )
          }
        >
          Получить два кода
        </button>
        {codes && (
          <>
            <Field
              label={"Прежний · демо " + codes.x.demo}
              value={old}
              on={O}
            />
            <Field label={"Новый · демо " + codes.y.demo} value={code} on={N} />
            <button
              onClick={() =>
                a.run(
                  "auth/change",
                  {
                    id: codes.y.id,
                    old: codes.x.id,
                    code,
                    oldCode: old,
                    device,
                  },
                  () => C(undefined),
                )
              }
            >
              Сменить номер и закрыть другие сеансы
            </button>
          </>
        )}
        {a.feedback}
      </div>
    </details>
  );
}
