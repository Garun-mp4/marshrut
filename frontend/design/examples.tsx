import {
  useEffect,
  useState,
  useRef,
  useLayoutEffect,
  type ComponentType,
} from "react";
import { createRoot } from "react-dom/client";
import { bindInteractions } from "../src/design/interaction";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import {
  ArrowRight,
  Bell,
  Check,
  Clock,
  MapPin,
  RotateCcw,
  Ticket,
  CircleCheck,
} from "lucide-react";
import {
  Button,
  NewPassword,
  Choices,
  Panel,
  Cabin,
  CabinEditor,
  Field,
  Feedback,
  Tag,
  Switch,
  Empty,
  SiteHeader,
  ProfileLink,
  ModeBar,
  modesFor,
  rub,
  Times,
  TripCard,
  Sheet,
  useDecision,
  DecisionProvider,
  SearchList,
  Tick,
} from "../src/design";

const trip = {
  a: 0,
  b: 1,
  stops: [
    {
      city: "Астрахань",
      at: "2026-07-18T09:30:00+04:00",
      zone: "Europe/Astrakhan",
      address: "Вокзальная площадь, 1",
    },
    {
      city: "Кизляр",
      at: "2026-07-18T13:20:00+03:00",
      zone: "Europe/Moscow",
      address: "Привокзальная площадь, 2",
    },
  ],
};
export function RouteTimes({ compact = true }: { compact?: boolean }) {
  return <Times t={trip} compact={compact} />;
}

function Journey() {
  const [open, show] = useState(false);
  return (
    <Panel>
      <div className="row">
        <b>18 июля</b>
        <Tag state="active">По расписанию</Tag>
      </div>
      <RouteTimes />
      <div className="row sample-fare">
        <strong>{rub(145000)}</strong>
        <Button onClick={() => show(true)}>
          О рейсе <ArrowRight size={17} />
        </Button>
      </div>
      {open && (
        <Sheet title="О рейсе" close={() => show(false)}>
          <RouteTimes compact={false} />
          <small>Местное время каждой остановки</small>
          <b>Оплата при посадке · {rub(145000)}</b>
        </Sheet>
      )}
    </Panel>
  );
}

function Roles() {
  const [role, pick] = useState("Водитель");
  const roles: Record<string, string[]> = {
    Пассажир: [],
    Водитель: ["driver"],
    Диспетчер: ["dispatch"],
    Владелец: ["owner"],
    "Несколько ролей": ["driver", "owner"],
    Администратор: [],
  };
  const modes = modesFor({
    roles: roles[role].map((r) => ({
      role: r,
      carrier_id: 1,
      carrier__name: "Северный берег",
    })),
  });
  const { pathname } = useLocation();
  const active = modes.find((m) => m.url === pathname) ?? modes[0];
  return (
    <Panel>
      <Field
        label="Права аккаунта"
        value={role}
        on={pick}
        options={Object.keys(roles)}
      />
      {modes.length > 1 && <ModeBar modes={modes} active={active.url} />}
      <small role="status">
        {role === "Администратор"
          ? "Вход в админку доступен из профиля."
          : modes.length === 1
            ? "Доступен только пассажирский режим. Переключатель скрыт."
            : "Активный режим · " + active.label}
      </small>
    </Panel>
  );
}

function NavigationExample() {
  const { pathname } = useLocation();
  const modes = modesFor({ roles: [{ role: "driver" }] });
  const driver = pathname.startsWith("/app/driver");
  return (
    <div className="stack">
      <SiteHeader>
        <ProfileLink name="Руслан" driver={driver} />
      </SiteHeader>
      <Panel>
        <ModeBar modes={modes} active={driver ? "/app/driver" : "/app"} />
        <div className="inset" role="status">
          {pathname.endsWith("/profile")
            ? driver
              ? "Настройки водителя"
              : "Мой профиль"
            : driver
              ? "Водитель · Рейсы и смены"
              : "Пассажир · Поиск и билеты"}
        </div>
      </Panel>
    </div>
  );
}

function Buttons() {
  const [busy, wait] = useState(false),
    [done, save] = useState(false);
  useEffect(() => {
    if (busy) {
      const id = setTimeout(() => {
        wait(false);
        save(true);
      }, 900);
      return () => clearTimeout(id);
    }
  }, [busy]);
  return (
    <Panel>
      <div className="sample-row">
        <Button
          pending={busy}
          onClick={() => {
            wait(true);
            save(false);
          }}
        >
          {busy ? "Сохраняем…" : "Сохранить"}
        </Button>
        <Button variant="soft" disabled={busy} onClick={() => save(false)}>
          Сбросить
        </Button>
        <Button disabled>Недоступно</Button>
      </div>
      <small role="status">
        {busy
          ? "Дождитесь завершения операции."
          : done
            ? "Изменения сохранены."
            : "Нажмите «Сохранить», чтобы проверить защиту от повторного нажатия."}
      </small>
    </Panel>
  );
}

function Fields() {
  const [name, type] = useState(""),
    [method, pick] = useState("Карта"),
    [remind, set] = useState(true),
    [touched, check] = useState(false);
  const bad = touched && (name.match(/\p{L}/gu)?.length ?? 0) < 2;
  return (
    <Panel>
      <Field
        label="Имя пассажира"
        value={name}
        on={type}
        placeholder="Анна"
        onBlur={() => check(true)}
        aria-invalid={bad}
        aria-describedby="name-help"
      />
      <small id="name-help" role={bad ? "alert" : undefined}>
        {bad ? "Укажите хотя бы две буквы." : "Введите не менее двух букв."}
      </small>
      <Choices
        label="Оплата"
        options={["Карта", "Наличные"]}
        value={method}
        on={pick}
      />
      <Switch
        title="Напомнить о рейсе"
        icon={Bell}
        hint={remind ? "За час до отправления" : "Напоминания выключены"}
        value={remind}
        on={set}
      />
    </Panel>
  );
}

const companies = [
  { id: 1, name: "Северный берег", state: "active" },
  { id: 2, name: "Каспийский путь", state: "pending" },
  { id: 3, name: "Тихая пристань", state: "suspended" },
];
function Cards() {
  const [detail, showDetail] = useState(false);
  const [current, select] = useState<(typeof companies)[number]>();
  return (
    <div className="stack sample-companies">
      <Link
        className="trip-link"
        to="/app/trip/1"
        onClick={(event) => {
          event.preventDefault();
          showDetail(true);
        }}
      >
        <TripCard
          t={{
            ...trip,
            price: 145000,
            carrier: "Северный берег",
            phase: "ready",
            reviews: [{ score: 5 }, { score: 4 }],
            bus: { count: 12 },
            free: 6,
          }}
          count={1}
          status="По расписанию"
        />
      </Link>
      {detail && (
        <Sheet title="О рейсе" close={() => showDetail(false)}>
          <RouteTimes compact={false} />
          <p>18 июля · Местное время</p>
          <b>Оплата при посадке · {rub(145000)}</b>
        </Sheet>
      )}
      <SearchList
        items={companies}
        search={(x) => [x.name]}
        placeholder="Название или номер"
        empty="Перевозчиков пока нет"
        filter={(x) => x.state}
        options={{
          "": "Все статусы",
          active: "Подтверждены",
          pending: "На проверке",
          suspended: "Приостановлены",
        }}
        render={(x) => (
          <button
            className="sample-company"
            onClick={() => select(companies.find((c) => c.id === x.id))}
          >
            <b>{x.name}</b>
            <Tag state={x.state} />
          </button>
        )}
      />
      {current && (
        <Sheet title={current.name} close={() => select(undefined)}>
          <Tag state={current.state} />
          <p>Учебная запись № {current.id}</p>
        </Sheet>
      )}
    </div>
  );
}
function Decisions() {
  const ask = useDecision();
  const [answer, say] = useState("");
  return (
    <Panel>
      <b>Обращение № 27</b>
      <p>Где найти место посадки?</p>
      <div className="sample-row">
        <Button
          onClick={async () => {
            const text = await ask({
              title: "Закрыть обращение?",
              message: "Решение увидит пассажир.",
              input: "Решение",
              accept: "Закрыть обращение",
            });
            if (text) say("Решение записано. " + text);
          }}
        >
          Зафиксировать решение
        </Button>
        <Button
          variant="soft"
          onClick={async () => {
            if (
              await ask({
                title: "Очистить пример?",
                message: "Введённое решение будет удалено из примера.",
                danger: true,
                accept: "Очистить",
              })
            )
              say("");
          }}
        >
          Очистить
        </Button>
      </div>
      <Feedback notice={answer} />
    </Panel>
  );
}

function States() {
  const [value, set] = useState("Пусто");
  return (
    <div className="stack">
      <Choices
        label="Состояние"
        value={value}
        on={set}
        options={["Пусто", "Загрузка", "Ошибка", "Без сети", "Успех"]}
      />
      {value === "Пусто" ? (
        <Empty icon={MapPin} title="Рейсов пока нет">
          <p>Попробуйте найти рейс на соседнюю дату.</p>
          <Button onClick={() => set("Успех")}>Искать на завтра</Button>
        </Empty>
      ) : value === "Загрузка" ? (
        <Panel>
          <span role="status">Загружаем рейсы…</span>
        </Panel>
      ) : value === "Ошибка" ? (
        <Panel>
          <Feedback error="Не удалось загрузить рейсы. Проверьте подключение." />
          <Button onClick={() => set("Успех")}>Повторить</Button>
        </Panel>
      ) : value === "Без сети" ? (
        <Panel>
          <Tag state="pending">Нет связи</Tag>
          <p>Копия от 09:25. Бронирование доступно после подключения.</p>
        </Panel>
      ) : (
        <Journey />
      )}
    </div>
  );
}
function Seats() {
  const [selected, select] = useState<number[]>([2]);
  const [list, set] = useState(false);
  const [editing, edit] = useState(false);
  const [layout, change] = useState({
    rows: [
      [1, 2, -1, 3],
      [4, 5, -1, 6],
      [7, 8, 9, 10],
    ],
    count: 10,
    quota: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  });
  if (editing)
    return (
      <Panel>
        <Button variant="plain" onClick={() => edit(false)}>
          К выбору места
        </Button>
        <CabinEditor value={layout} onChange={change} />
      </Panel>
    );
  return (
    <Panel>
      <Button variant="soft" onClick={() => edit(true)}>
        Открыть редактор водителя
      </Button>
      <Tick value={list} on={set}>
        Показать списком
      </Tick>
      <Cabin
        list={list}
        bus={{
          rows: [
            [1, 2, -1, 3],
            [4, 5, -1, 6],
            [7, 8, 9, 10],
          ],
        }}
        taken={{ 1: "taken", 6: "hold", 10: "offline" }}
        selected={selected}
        on={(n: number) =>
          select(
            selected.includes(n)
              ? selected.filter((x) => x !== n)
              : [...selected, n],
          )
        }
      />
      <b role="status">
        {selected.length
          ? "Места " +
            selected.join(", ") +
            " · " +
            rub(selected.length * 145000)
          : "Выберите место"}
      </b>
    </Panel>
  );
}
function Motion() {
  const [n, replay] = useState(0);
  return (
    <Panel>
      <div key={n} className="driver-win sample-motion">
        <div className="win-icon">
          <Check size={40} />
        </div>
        <h3>Настройки сохранены</h3>
      </div>
      <Button variant="soft" onClick={() => replay(n + 1)}>
        <RotateCcw size={17} />
        Повторить
      </Button>
      <small className="sample-reduced">
        Уменьшение движения включено. Показан результат без анимации.
      </small>
    </Panel>
  );
}
function Typography() {
  return (
    <Panel>
      <small>Заголовок страницы</small>
      <h1>Мои поездки</h1>
      <h2>Ближайший рейс</h2>
      <p>Посадка начнётся за 15 минут до отправления.</p>
      <small>Время местное</small>
    </Panel>
  );
}
function Access() {
  const [yes, toggle] = useState(false);
  return (
    <Panel>
      <Tick value={yes} on={toggle}>
        Напомнить о рейсе
      </Tick>
      <div className="sample-row">
        <Tag state={yes ? "active" : "pending"}>
          {yes ? <CircleCheck size={16} /> : <Clock size={16} />}
          {yes ? "Включено" : "Выключено"}
        </Tag>
        <Button variant="soft" onClick={() => toggle(false)}>
          Сбросить
        </Button>
      </div>
      <small>Перейдите к флажку клавишей Tab и нажмите пробел.</small>
    </Panel>
  );
}
function Layout() {
  return (
    <div className="duo">
      <Panel>
        <Ticket size={24} />
        <h3>Поездка</h3>
        <span>18 июля · 09:30</span>
      </Panel>
      <Panel>
        <MapPin size={24} />
        <h3>Посадка</h3>
        <span>Вокзальная площадь, 1</span>
      </Panel>
    </div>
  );
}
const samples: Record<string, ComponentType> = {
  structure: Journey,
  roles: Roles,
  type: Typography,
  layout: Layout,
  motion: Motion,
  navigation: NavigationExample,
  buttons: Buttons,
  fields: Fields,
  passwords: function Passwords() {
    const [value, set] = useState(""),
      [repeat, confirm] = useState("");
    const examples: Record<string, string> = {
      Пусто: "",
      Слабый: "Пример",
      "Средняя надёжность": "Маяк7-Луг",
      Надёжный: "Киви-82_Фьорд$Клён!Век",
    };
    return (
      <Panel>
        <div className="sample-row">
          {Object.entries(examples).map(([key, sample]) => (
            <Button
              key={key}
              variant="soft"
              onClick={() => {
                set(sample);
                confirm(sample);
              }}
            >
              {key}
            </Button>
          ))}
        </div>
        <small>
          Сгенерируйте пароль, затем измените его вручную и сравните оценку.
        </small>
        <NewPassword value={value} on={set} repeat={repeat} confirm={confirm} />
      </Panel>
    );
  },
  cards: Cards,
  dialogs: Decisions,
  states: States,
  seats: Seats,
  access: Access,
};
export function hasExample(id: string) {
  return Object.hasOwn(samples, id);
}

// The frame has its own viewport, focus and router. A width on a div would
// leave the application's media queries bound to the handbook window.
export function Example({ id, title }: { id: string; title: string }) {
  const [size, pick] = useState("Авто");
  const [available, measure] = useState(0);
  const ref = useRef<HTMLIFrameElement>(null);
  useLayoutEffect(() => {
    const frame = ref.current!,
      doc = frame.contentDocument!;
    doc.documentElement.lang = "ru";
    const unbind = bindInteractions(doc);
    doc.body.style.margin = "0";
    const outer = frame.parentElement!;
    let updateWidth = 0,
      updateHeight = 0;
    const widths = new ResizeObserver(([entry]) => {
      cancelAnimationFrame(updateWidth);
      updateWidth = requestAnimationFrame(() =>
        measure(Math.floor(entry.contentRect.width)),
      );
    });
    widths.observe(outer);
    const styles = Array.from(
      document.querySelectorAll("style, link[rel=stylesheet]"),
      (s) => s.cloneNode(true),
    );
    doc.head.append(...styles);
    const box = doc.createElement("div");
    box.className = "sample";
    doc.body.append(box);
    const root = createRoot(box);
    const Demo = samples[id];
    root.render(
      <MemoryRouter initialEntries={["/app"]}>
        <DecisionProvider>
          <Demo />
        </DecisionProvider>
      </MemoryRouter>,
    );
    let dialogOpen = false;
    const resize = () => {
      const height = Math.ceil(box.getBoundingClientRect().height);
      const open = !!box.querySelector("dialog[open]");
      frame.style.height = Math.max(height, open ? 490 : 0) + "px";
      if (open && !dialogOpen) frame.scrollIntoView({ block: "nearest" });
      dialogOpen = open;
    };
    const watcher = new ResizeObserver(() => {
      cancelAnimationFrame(updateHeight);
      updateHeight = requestAnimationFrame(resize);
    });
    const dialogs = new MutationObserver(resize);
    watcher.observe(box);
    dialogs.observe(box, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    return () => {
      cancelAnimationFrame(updateHeight);
      cancelAnimationFrame(updateWidth);
      watcher.disconnect();
      unbind();
      dialogs.disconnect();
      widths.disconnect();
      queueMicrotask(() => {
        root.unmount();
        box.remove();
        styles.forEach((s) => s.parentNode?.removeChild(s));
      });
    };
  }, [id]);
  return (
    <section className="ds-demo">
      <div className="ds-demo-bar">
        <strong>Пример</strong>
        {available > 390 ? (
          <Choices
            label="Ширина примера"
            options={["Авто", "390 px", "320 px"]}
            value={size}
            on={pick}
          />
        ) : (
          <small>{available} px</small>
        )}
      </div>
      <div className="ds-canvas">
        <iframe
          title={"Пример · " + title}
          ref={ref}
          style={{
            width:
              size === "Авто" || available <= 390
                ? "100%"
                : size.replace(" ", ""),
          }}
        />
      </div>
    </section>
  );
}
