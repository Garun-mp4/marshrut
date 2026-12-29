import { Button } from "./design/controls";
import { useContext, useState, useId } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowLeftRight,
  Building2,
  BusFront,
  CalendarDays,
  ChevronRight,
  CheckCircle2,
  Clock3,
  ContactRound,
  MailOpen,
  ShieldCheck,
  Ticket,
  UserRound,
  UsersRound,
  Wallet,
} from "lucide-react";
import { DriverSuccess, StaffPin, validPin } from "./DriverRegistration";
import {
  Session,
  Field,
  useAction,
  useData,
  Identity,
  blank,
  useLogout,
  Wait,
  stamp,
} from "./ui";
import { api, type Data } from "./net";
import { ProfileHome } from "./ProfileHome";
import { phoneLabel } from "./profileTools";
import { Choice, Entry, Empty } from "./Entry";

export function Account({ mode }: { mode: string }) {
  const u = useContext(Session);
  const { hash } = useLocation();
  if (mode === "profile") return <ProfileHome />;
  return mode === "business" ? (
    <Business key={u.id} />
  ) : (
    <Invitation key={u.id + hash} token={hash.slice(1)} />
  );
}

export function AccountLine() {
  const u = useContext(Session),
    logout = useLogout(true);
  const [failed, fail] = useState(false);
  return (
    <div className="entry-account">
      <UserRound size={20} aria-hidden />
      <span>
        <b>{u.name || "Мой профиль"}</b>
        <small>{u.email || phoneLabel(u.phone || "")}</small>
      </span>
      <button
        type="button"
        className="plain"
        onClick={() => logout().catch(() => fail(true))}
      >
        <ArrowLeftRight size={16} />
        Сменить аккаунт
      </button>
      {failed && (
        <small role="alert">Не удалось выйти. Проверьте соединение.</small>
      )}
    </div>
  );
}

export function DriverEntry() {
  return (
    <Entry
      icon={BusFront}
      title="Стать водителем"
      subtitle="Управляйте рейсами из панели водителя. Ваши билеты и бронирования останутся в режиме пассажира."
    >
      <section className="entry-block">
        <h2>Свои рейсы</h2>
        <p>Откройте личный кабинет водителя в этом аккаунте.</p>
        <div className="entry-benefits">
          <span>
            <BusFront />
            Автопарк
          </span>
          <span>
            <CalendarDays />
            График
          </span>
          <span>
            <Wallet />
            Финансы
          </span>
        </div>
        <Link
          className="btn"
          state={{ fromDriver: true }}
          to="/app/become-driver"
        >
          Зарегистрироваться <ArrowRight size={18} />
        </Link>
      </section>
      <section className="entry-block">
        <h2>Работа в компании</h2>
        <Choice
          title="Открыть приглашение"
          hint="По ссылке от перевозчика"
          icon={MailOpen}
          to="/app/invite"
        />
      </section>
      <AccountLine />
    </Entry>
  );
}

const roles: Record<string, string> = {
  owner: "Управление",
  driver: "Водитель",
  dispatch: "Диспетчерская",
};
const companyURL = (role: string, id: number) =>
  role === "driver" ? "/app/driver?carrier=" + id : "/app/company/" + id;
const status: Record<string, string> = {
  pending: "Заявка на проверке",
  active: "Компания подключена",
  rejected: "Заявка отклонена",
  suspended: "Работа приостановлена",
};

function Business() {
  const u = useContext(Session),
    a = useAction();
  const q = useData("applications", 10000);
  const [name, setName] = useState(""),
    [details, setDetails] = useState("");
  const members: Data[] = u.roles || [];
  const applications: Data[] = (q.data || []).filter(
    (x: Data) =>
      x.state !== "active" ||
      !members.some((r) => r.carrier_id === x.id && r.role === "owner"),
  );
  const duplicate = applications.some(
    (x) =>
      x.state === "pending" &&
      x.name.toLowerCase() === name.trim().toLowerCase(),
  );
  return (
    <Entry
      title="Перевозчикам"
      icon={Building2}
      subtitle="Владелец управляет автопарком, расписанием и командой. Для самостоятельных рейсов достаточно кабинета водителя."
    >
      {members.length > 0 && (
        <section className="entry-block">
          <h2>Мои кабинеты</h2>
          {members.map((r) => (
            <Choice
              key={r.role + r.carrier_id}
              to={companyURL(r.role, r.carrier_id)}
              icon={r.role === "driver" ? BusFront : Building2}
              title={r.carrier__name + " · " + roles[r.role]}
              hint={r.role === "driver" ? "Панель водителя" : "Открыть кабинет"}
            />
          ))}
        </section>
      )}
      {q.isError && <Wait q={q} />}
      {!!applications.length && (
        <section className="entry-block" aria-live="polite">
          <h2>Мои заявки</h2>
          {applications.map((x) => (
            <div key={x.id} className="entry-application">
              {x.state === "pending" ? (
                <Clock3 size={21} />
              ) : (
                <Building2 size={21} />
              )}
              <div>
                <b>{x.name}</b>
                <small>
                  № {x.id} · <span>{status[x.state]}</span>
                </small>
              </div>
            </div>
          ))}
        </section>
      )}
      <form
        className="entry-block"
        onSubmit={(e) => {
          e.preventDefault();
          if (!duplicate && name.trim() && details.trim())
            a.run(
              "apply",
              { name: name.trim(), details: details.trim() },
              () => {
                setName("");
                setDetails("");
                window.scrollTo(0, 0);
              },
              "",
            );
        }}
      >
        <h2>Подключить компанию</h2>
        <p>
          После одобрения заявки здесь появится вход в управление. Для демо
          укажите вымышленные данные.
        </p>
        <Field
          label="Название"
          value={name}
          on={setName}
          placeholder="Например, Северный берег"
          required
        />
        <label>
          Сведения о перевозчике и маршруте
          <textarea
            rows={3}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Между какими городами ходят автобусы, сколько их в парке"
            required
          />
        </label>
        {duplicate && (
          <small role="status">Заявка на эту компанию уже на проверке.</small>
        )}
        {a.feedback}
        <Button
          type="submit"
          pending={a.busy}
          disabled={duplicate || !name.trim() || !details.trim()}
        >
          Отправить заявку <ArrowRight size={17} />
        </Button>
      </form>
      <section className="entry-block">
        {!members.some((r) => r.role === "driver") && (
          <Choice
            icon={BusFront}
            title="Стать водителем"
            hint="Создать кабинет для своих рейсов"
            to="/app/driver"
          />
        )}
        <Choice
          icon={MailOpen}
          title="Открыть приглашение"
          hint="Войти в команду перевозчика"
          to="/app/invite"
        />
      </section>
      <AccountLine />
    </Entry>
  );
}

function InviteLink() {
  const [link, set] = useState("");
  const nav = useNavigate();
  const [invalid, fail] = useState(false);
  return (
    <form
      className="entry-block"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          const url = new URL(link.trim(), location.origin);
          if (
            url.origin === location.origin &&
            url.pathname === "/app/invite" &&
            /^#[0-9a-f]{32}$/i.test(url.hash)
          ) {
            nav("/app/invite" + url.hash, { replace: true });
            return;
          }
        } catch {
          /* show the same message for malformed and unrelated links */
        }
        fail(true);
      }}
    >
      <h2>Ссылка на приглашение</h2>
      <label>
        Вставьте ссылку
        <input
          type="text"
          inputMode="url"
          required
          autoComplete="off"
          placeholder={location.origin + "/app/invite#…"}
          value={link}
          onChange={(e) => {
            set(e.target.value);
            fail(false);
          }}
        />
      </label>
      {invalid && (
        <small role="alert">
          Вставьте полную ссылку на приглашение из этого приложения.
        </small>
      )}
      <button disabled={!link.trim()}>
        Открыть приглашение <ArrowRight size={18} />
      </button>
      <small>
        Если ссылки ещё нет, попросите отправителя создать её для вашей почты.
      </small>
    </form>
  );
}

function Invitation({ token }: { token: string }) {
  const u = useContext(Session),
    a = useAction();
  const [person, set] = useState<Data>({ ...blank, ...u.profile });
  const [joined, finish] = useState<Data>();
  const [pin, setPin] = useState(""),
    [again, repeat] = useState("");
  const request = useId();
  const preview = useQuery<Data>({
    queryKey: ["invite-preview", u.id, request],
    queryFn: () => api("invite-preview", { token }),
    enabled: !!token && !joined,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: "static",
    gcTime: 0,
  });
  const info = preview.data;
  if (joined?.role === "driver")
    return <DriverSuccess carrier={joined.carrier} />;
  if (joined) {
    const staff = !!joined.carrier;
    return (
      <Empty icon={CheckCircle2} title="Приглашение принято">
        <p>
          {staff
            ? "Теперь вам доступен кабинет компании."
            : joined.role === "traveler"
              ? "Билет доступен в разделе «Мои поездки»."
              : "Теперь отправитель сможет оформить для вас билет."}
        </p>
        <Link
          className="btn"
          to={
            staff
              ? companyURL(joined.role, joined.carrier)
              : joined.role === "traveler"
                ? "/app/orders"
                : "/app/profile"
          }
          replace
        >
          {staff
            ? roles[joined.role]
            : joined.role === "traveler"
              ? "Мои поездки"
              : "Мой профиль"}
          <ChevronRight size={18} />
        </Link>
      </Empty>
    );
  }
  const companion = info?.role === "companion",
    traveler = info?.role === "traveler";
  const staff = info && roles[info.role];
  const createPin = !!staff && !u.hasStaffPin;
  return (
    <Entry
      title="Приглашение"
      icon={MailOpen}
      subtitle="Войдите с почтой, на которую пришло приглашение. Ссылку можно использовать один раз в течение суток."
    >
      <AccountLine />
      {!token ? (
        <InviteLink />
      ) : preview.isError ? (
        <>
          <section className="entry-block">
            <h2>Приглашение недоступно</h2>
            <p role="alert">
              {(preview.error as Data).status
                ? preview.error.message
                : "Проверьте подключение и повторите попытку."}
            </p>
            <button className="soft" onClick={() => preview.refetch()}>
              Повторить
            </button>
          </section>
          <InviteLink />
        </>
      ) : !info ? (
        <Wait q={preview} />
      ) : (
        <section className="entry-block">
          <span className="entry-symbol">
            {staff ? <UsersRound /> : traveler ? <Ticket /> : <ContactRound />}
          </span>
          <h2>
            {staff
              ? info.company
              : companion
                ? "Данные попутчика"
                : "Доступ к поездке"}
          </h2>
          {staff ? (
            <>
              <b>{staff}</b>
              <p>
                {info.role === "driver"
                  ? info.editor
                    ? "Вы сможете вести рейсы, менять автопарк и расписание."
                    : "В панели водителя появятся назначенные рейсы."
                  : info.role === "owner"
                    ? "Вам откроется управление компанией и сотрудниками."
                    : "Вам откроются рейсы, ведомости и смены компании."}
              </p>
            </>
          ) : companion ? (
            <>
              <p>Передайте отправителю данные для оформления билета.</p>
              <Identity p={person} set={set} />
            </>
          ) : (
            <p>
              После принятия вы сможете открыть свой билет и следить за
              изменениями рейса.
            </p>
          )}
          {createPin && (
            <StaffPin
              pin={pin}
              again={again}
              setPin={setPin}
              confirm={repeat}
            />
          )}
          <small>
            <ShieldCheck size={16} /> Действует до {stamp(info.until)}
          </small>
          {a.feedback}
          <button
            disabled={a.busy || (createPin && !validPin(pin, again))}
            onClick={() =>
              a.run(
                "accept",
                {
                  token,
                  ...(companion ? { identity: person } : {}),
                  ...(createPin ? { pin } : {}),
                },
                finish,
                "",
              )
            }
          >
            Принять приглашение
          </button>
        </section>
      )}
    </Entry>
  );
}
