import { useContext, useState, useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Bell,
  Building2,
  BusFront,
  ChevronRight,
  CircleUserRound,
  ContactRound,
  Headphones,
  LogOut,
  ShieldCheck,
  Star,
  Tickets,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { type Data } from "./net";
import { Session, useLogout, useData } from "./ui";
import { CurrentTrip } from "./CurrentTrip";
import { driverScore, formatScore } from "./DriverCard";
import { ProfileAvatar } from "./design";
import { phoneLabel, yearsLabel } from "./profileTools";
import {
  PassengerData,
  TripReminders,
  Companions,
  Cases,
  reminders,
  enabled,
} from "./AccountDialogs";
import "./account.css";

type Destination = { to: string; fromCab?: boolean } | { onClick: () => void };
export function ProfileRow({
  title,
  icon: Icon,
  hint,
  tone = "blue",
  ...action
}: {
  title: string;
  icon: LucideIcon;
  hint?: string;
  tone?: "blue" | "green" | "violet" | "orange" | "slate";
} & Destination) {
  const content = (
    <>
      <span aria-hidden className={"profile-symbol " + tone}>
        <Icon size={20} />
      </span>
      <span className="profile-label">
        <b>{title}</b>
        {hint && <small>{hint}</small>}
      </span>
      <ChevronRight aria-hidden size={18} />
    </>
  );
  return "to" in action ? (
    <Link
      className="profile-row"
      to={action.to}
      state={action.fromCab ? { fromCab: true } : undefined}
    >
      {content}
    </Link>
  ) : (
    <button type="button" className="profile-row" onClick={action.onClick}>
      {content}
    </button>
  );
}
export function ProfileGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="profile-group">
      <h2>{title}</h2>
      <div className="work-menu">{children}</div>
    </section>
  );
}

const jobs: Record<string, string> = {
  owner: "Владелец",
  driver: "Водитель",
  dispatch: "Диспетчер",
};
type Panel = "documents" | "notifications" | "invite" | "cases";
export function ProfileHome({
  driver,
  role,
  back,
  children,
}: {
  driver?: Data;
  role?: Data;
  back?: () => void;
  children?: ReactNode;
}) {
  const u = useContext(Session);
  const badge = useData(driver ? "" : "notices?badge=1", 10000).data;
  const logout = useLogout();
  const personal = useData(driver ? "" : "personal");
  const [panel, open] = useState<Panel>();
  const [notice, say] = useState("");
  const [leaving, leave] = useState(false);
  const [failure, fail] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => say(""), 3600);
    return () => clearTimeout(timer);
  }, [notice]);
  const dialogs = {
    close: () => open(undefined),
    saved: (text: string) => {
      open(undefined);
      say(text);
    },
  };
  const roles: Data[] = u.roles || [];
  const drives = roles.some((r) => r.role === "driver");
  const extra = roles.filter((r) => r.role !== "driver");
  const who = driver?.public.name || u.name || "Пассажир";
  const job = driver
    ? "Водитель"
    : drives
      ? "Пассажир"
      : u.admin
        ? "Администратор"
        : jobs[extra[0]?.role] || "Пассажир";
  const score = driver && driverScore(driver.public.reviews || []);
  const doc = u.profile;
  const active = reminders.filter((r) => enabled(u.prefs, r.key)).length;
  const cases: Data[] = personal.data?.cases || [];
  const waiting = cases.filter((x) => !x.closed).length;
  const grants = personal.data?.grants;
  const ready = grants?.filter((g: Data) => g.ready).length;
  async function signOut() {
    leave(true);
    fail("");
    try {
      await logout();
    } catch {
      fail("Не удалось выйти. Проверьте подключение и повторите попытку.");
    } finally {
      leave(false);
    }
  }
  return (
    <div className="account-home">
      <div className="account-bar">
        <div className="account-title">
          {back ? (
            <button className="round" onClick={back} aria-label="Назад">
              <ArrowLeft size={22} />
            </button>
          ) : (
            <Link to="/app" className="round" aria-label="К поиску">
              <ArrowLeft size={22} />
            </Link>
          )}
          <h1>{driver ? "Настройки водителя" : "Мой профиль"}</h1>
        </div>
      </div>
      <div className="account-grid">
        <div className="profile-column">
          <section className="profile-identity">
            <ProfileAvatar name={who} photo={driver?.public.avatar} />
            <div className="profile-name">
              {(who !== job || role) && (
                <small>
                  {job}
                  {role &&
                    role.carrier__name !== who &&
                    " · " + role.carrier__name}
                </small>
              )}
              <h2>{who}</h2>
              <small>{u.email || phoneLabel(u.phone || "")}</small>
            </div>
            {driver && (
              <div className="driver-summary">
                <Link to="/app/driver/cab/ratings" state={{ fromCab: true }}>
                  <Star size={16} aria-hidden />
                  {score ? formatScore(score) + " из 5" : "Нет оценок"}
                </Link>
                <span>Стаж · {yearsLabel(driver.public.years || 0)}</span>
              </div>
            )}
          </section>
          {!driver && !drives && (
            <ProfileGroup title="Работа водителем">
              <ProfileRow
                title="Стать водителем"
                icon={BusFront}
                hint="Добавьте автомобиль и откройте свои рейсы"
                to="/app/become-driver"
              />
            </ProfileGroup>
          )}
          {!driver && (
            <>
              <CurrentTrip />
              <ProfileGroup title="События поездок">
                <ProfileRow
                  icon={Bell}
                  title="Лента уведомлений"
                  hint={
                    badge && badge.user === u.id && badge.unread
                      ? "Непрочитанных · " + badge.unread
                      : "Изменения и предложения"
                  }
                  to="/app/notices"
                />
              </ProfileGroup>
            </>
          )}
          {driver && (
            <ProfileGroup title="Рабочий профиль">
              {!driver.p.ready && (
                <ProfileRow
                  title="Начать настройку"
                  icon={CircleUserRound}
                  hint="Профиль и связь за 4 шага"
                  to="/app/driver/cab/setup"
                  fromCab
                />
              )}
              <ProfileRow
                title="О себе"
                hint="Фото, имя и стаж"
                icon={CircleUserRound}
                to="/app/driver/cab/personal"
                fromCab
              />
              <ProfileRow
                title="Контакты"
                hint="Что увидят пассажиры"
                icon={ContactRound}
                tone="green"
                to="/app/driver/cab/contacts"
                fromCab
              />
              <ProfileRow
                title="Публичный профиль"
                icon={UsersRound}
                tone="violet"
                to="/app/driver/cab/preview"
                fromCab
              />
              <ProfileRow
                title="Рейтинг и отзывы"
                icon={Star}
                tone="orange"
                to="/app/driver/cab/ratings"
                fromCab
              />
            </ProfileGroup>
          )}
          {!driver && (
            <ProfileGroup title="Мои поездки">
              <ProfileRow
                to="/app/orders"
                title="Билеты и брони"
                hint="Активные поездки и история"
                icon={Tickets}
              />
              <ProfileRow
                title="Попутчики"
                hint={
                  ready
                    ? "Можно выбрать при покупке · " + ready
                    : grants?.length
                      ? "Ожидают ответа · " + grants.length
                      : "Пригласить по ссылке"
                }
                icon={UsersRound}
                tone="green"
                onClick={() => open("invite")}
              />
            </ProfileGroup>
          )}
          {(!!u.finances?.length || u.admin) && (
            <ProfileGroup title="Финансы">
              {u.finances?.map((c: Data) => (
                <ProfileRow
                  key={c.id}
                  title={c.name}
                  hint={c.reviewOnly ? "Заявки на возврат" : "Баланс и вывод"}
                  icon={Building2}
                  to={"/app/finance?carrier=" + c.id}
                />
              ))}
              {u.admin && (
                <ProfileRow
                  title="Сверка платежей"
                  icon={ShieldCheck}
                  to="/app/finance"
                />
              )}
            </ProfileGroup>
          )}
          {!driver && (extra.length > 0 || u.admin) && (
            <ProfileGroup title="Рабочие кабинеты">
              {extra.map((r) => (
                <ProfileRow
                  key={r.role + r.carrier_id}
                  title={r.carrier__name}
                  icon={Building2}
                  hint={jobs[r.role]}
                  to={"/app/company/" + r.carrier_id}
                />
              ))}
              {u.admin && (
                <ProfileRow
                  title="Перейти в режим администратора"
                  hint="Управление платформой"
                  icon={ShieldCheck}
                  to="/app/admin"
                />
              )}
            </ProfileGroup>
          )}
        </div>
        <div className="profile-column">
          {children}
          {!driver && (
            <ProfileGroup title="Личные настройки">
              <ProfileRow
                title="Данные пассажира"
                hint={
                  doc?.number
                    ? doc.type +
                      " · ••••" +
                      (doc.number.length > 4 ? " " + doc.number.slice(-4) : "")
                    : "Заполнить для быстрой покупки"
                }
                icon={ContactRound}
                onClick={() => open("documents")}
              />
              <ProfileRow
                title="Уведомления"
                hint={
                  active
                    ? "Включено " + active + " из " + reminders.length
                    : "Выключены"
                }
                icon={Bell}
                tone="violet"
                onClick={() => open("notifications")}
              />
              <ProfileRow
                title="Мои обращения"
                hint={
                  waiting
                    ? "На рассмотрении · " + waiting
                    : cases.length
                      ? "Всего · " + cases.length
                      : "Ответы и пересмотр решений"
                }
                icon={Headphones}
                tone="orange"
                onClick={() => open("cases")}
              />
            </ProfileGroup>
          )}
          <ProfileGroup title="Аккаунт">
            <ProfileRow
              title="Безопасность"
              hint="Почта, пароль и сеансы"
              icon={ShieldCheck}
              to="/app/security"
            />
          </ProfileGroup>
          <button className="account-exit" disabled={leaving} onClick={signOut}>
            <LogOut size={18} />
            Выйти
          </button>
          {failure && (
            <p className="alert" role="alert">
              {failure}
            </p>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" className="account-notice">
          {notice}
        </p>
      )}
      {panel === "documents" && <PassengerData {...dialogs} />}
      {panel === "notifications" && <TripReminders {...dialogs} />}
      {panel === "invite" && (
        <Companions close={dialogs.close} grants={grants} />
      )}
      {panel === "cases" && <Cases close={dialogs.close} query={personal} />}
    </div>
  );
}
