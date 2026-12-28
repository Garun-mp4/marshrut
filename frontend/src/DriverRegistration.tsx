import { useContext, useState, useEffect, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BusFront,
  Check,
  ChevronLeft,
  MousePointer2,
  UserRound,
} from "lucide-react";
import logo from "./assets/logo-black-no-bg.svg";
import { Field, Session, useAction } from "./ui";
import { phoneLabel } from "./profileTools";
import { ModeBar, modesFor } from "./Modes";
import type { Data } from "./net";

export function DriverSuccess({ carrier }: { carrier: number }) {
  const modes = modesFor(useContext(Session));
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return (
    <section className="driver-win narrow panel stack" role="status">
      <div className="blue-shower" aria-hidden>
        {Array.from({ length: 52 }, (_, i) => (
          <i
            key={i}
            style={
              {
                left: ((i * 37) % 101) + "%",
                animationDelay: ((i * 83) % 650) + "ms",
                "--sway": ((i * 17) % 93) - 46 + "px",
              } as CSSProperties
            }
          />
        ))}
      </div>
      <div className="win-icon">
        <Check size={40} strokeWidth={3} />
      </div>
      <h1>
        Поздравляем!
        <br />
        Теперь вы водитель!
      </h1>
      <p>
        Вам доступна панель водителя. Здесь вы увидите свои рейсы, расписание и
        отчёты по сменам.
      </p>
      <figure>
        <div className="win-preview" aria-hidden>
          <div className="row">
            <b>
              <img src={logo} width="32" height="16" alt="" /> MARSHRUT
            </b>
            <UserRound size={18} />
          </div>
          <ModeBar preview modes={modes.length > 1 ? modes : undefined} />
          <MousePointer2
            className="win-pointer"
            fill="#0066cc"
            stroke="white"
            size={32}
          />
        </div>
        <figcaption>Переключайтесь между режимами вверху экрана.</figcaption>
      </figure>
      <Link className="btn" replace to={"/app/driver?carrier=" + carrier}>
        Перейти в панель водителя <ArrowRight size={18} />
      </Link>
      <Link className="return-app" replace to="/app">
        Вернуться в приложение
      </Link>
    </section>
  );
}

export function DriverRegistration() {
  const u = useContext(Session),
    a = useAction();
  const [name, setName] = useState(u.name === "Пассажир" ? "" : u.name || "");
  const [years, setYears] = useState("");
  const [pin, setPin] = useState("");
  const [again, confirm] = useState("");
  const [joined, finish] = useState<number>();
  const role = u.roles?.find((r: Data) => r.role === "driver");
  if (joined || role)
    return <DriverSuccess carrier={joined || role.carrier_id} />;
  const valid =
    name.trim().length >= 2 &&
    /\p{L}/u.test(name) &&
    /^\d{1,2}$/.test(years) &&
    +years <= 80 &&
    (u.hasStaffPin || (/^\d{4,8}$/.test(pin) && pin === again));
  return (
    <div className="narrow stack signup-driver">
      <Link to="/app/profile">
        <ChevronLeft size={18} /> Мой профиль
      </Link>
      <form
        className="panel stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid)
            a.run(
              "driver/register",
              {
                name: name.trim(),
                years: +years,
                ...(u.hasStaffPin ? {} : { pin }),
              },
              (result) => finish(result.carrier),
              "",
            );
        }}
      >
        <div className="win-icon">
          <BusFront size={30} />
        </div>
        <h1>Стать водителем</h1>
        <p>
          Создайте личный кабинет для своих рейсов. Билеты и поездки останутся в
          режиме пассажира.
        </p>
        <b>{phoneLabel(u.phone)}</b>
        <Field
          label="Имя и фамилия"
          placeholder="Алексей Иванов"
          required
          maxLength={70}
          value={name}
          on={setName}
        />
        {name && (name.trim().length < 2 || !/\p{L}/u.test(name)) && (
          <small role="alert">Укажите имя водителя.</small>
        )}
        <Field
          label="Стаж вождения, лет"
          placeholder="От 0 до 80"
          required
          inputMode="numeric"
          maxLength={2}
          value={years}
          on={setYears}
        />
        {years && (!/^\d{1,2}$/.test(years) || +years > 80) && (
          <small role="alert">Укажите целое число от 0 до 80.</small>
        )}
        {!u.hasStaffPin && (
          <>
            <div className="pin-fields">
              <Field
                label="Придумайте PIN"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={8}
                required
                value={pin}
                on={setPin}
              />
              <Field
                label="Повторите PIN"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={8}
                required
                value={again}
                on={confirm}
              />
            </div>
            <small>
              Запомните PIN из 4–8 цифр. Он понадобится при следующем входе
              вместе с кодом из СМС.
            </small>
            {pin && !/^\d{4,8}$/.test(pin) && (
              <small role="alert">Введите от 4 до 8 цифр.</small>
            )}
            {again && again !== pin && (
              <small role="alert">PIN не совпадают</small>
            )}
          </>
        )}
        {a.feedback}
        <button disabled={a.busy || !valid}>
          Зарегистрироваться <ArrowRight size={18} />
        </button>
        <small>
          Работаете в компании? Откройте приглашение от перевозчика, чтобы
          получить доступ к его рейсам.
        </small>
      </form>
    </div>
  );
}
