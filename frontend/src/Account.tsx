import { DriverSuccess } from "./DriverRegistration";
import { useState, useContext } from "react";
import { Link } from "react-router-dom";
import {
  Session,
  Title,
  Field,
  useAction,
  Identity,
  blank,
  useLogout,
} from "./ui";
import { type Data } from "./net";
import { ProfileHome } from "./ProfileHome";
export function Account({ mode }: { mode: string }) {
  return mode === "profile" ? <ProfileHome /> : <Membership mode={mode} />;
}
function Membership({ mode }: { mode: string }) {
  const [joined, setJoined] = useState<number>();
  const logout = useLogout();
  const u = useContext(Session),
    a = useAction(),
    [p, P] = useState({ ...blank, ...u.profile }),
    [name, N] = useState(""),
    [details, D] = useState("");
  if (
    joined &&
    u.roles?.some((r: Data) => r.role === "driver" && r.carrier_id === joined)
  )
    return <DriverSuccess carrier={joined} />;
  return (
    <div className="narrow stack">
      <Title back="/app">
        {mode === "business" ? "Перевозчикам" : "Приглашение"}
      </Title>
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
        ) : (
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
                  (result) => {
                    if (result.role === "driver") setJoined(result.carrier);
                  },
                  "Приглашение принято",
                )
              }
            >
              Принять приглашение
            </button>
          </>
        )}
        {a.feedback}
      </div>
    </div>
  );
}
