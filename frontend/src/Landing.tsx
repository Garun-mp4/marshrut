import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ChevronRight,
  Menu,
  X,
  Pause,
  Play,
  ArrowLeft,
  ArrowLeftRight,
} from "lucide-react";
import { Brand } from "./ui";
import "./landing.css";
const features = [
  [
    "Кресло у окна. Третий ряд.",
    "Видно весь салон, от двери до заднего ряда. Выберите № 7 или найдите два места рядом.",
    "seat",
    "Синее кресло у окна",
  ],
  [
    "С чемоданом или налегке.",
    "Добавьте багаж к каждому месту. Стоимость поездки обновится до подтверждения.",
    "bag",
    "Чемодан и дорожная сумка",
  ],
  [
    "Встречаемся у синего навеса.",
    "Адрес, ориентир и точка на карте помогут найти место посадки. Проверьте номер автобуса в карточке поездки.",
    "stop",
    "Павильон остановки",
  ],
];
function Photo({ name, alt, main = false }: any) {
  return (
    <img
      alt={alt}
      loading={main ? "eager" : "lazy"}
      fetchPriority={main ? "high" : "auto"}
      decoding="async"
      src={"/media/" + name + (name === "bus" ? 960 : 800) + ".webp"}
      srcSet={(name === "bus" ? [480, 960, 1760] : [320, 800])
        .map((w) => "/media/" + name + w + ".webp " + w + "w")
        .join(",")}
      sizes={
        main
          ? "(max-width: 900px) 85vw, 820px"
          : "(max-width: 700px) 66vw, 440px"
      }
    />
  );
}
function Phone({ screen, alt, main = false }: any) {
  return (
    <div className="phone">
      <img
        src={"/media/" + screen + ".webp"}
        width="390"
        height="844"
        loading={main ? "eager" : "lazy"}
        alt={alt}
      />
    </div>
  );
}
function Carousel() {
  const [active, A] = useState(0),
    [auto, P] = useState(
      !matchMedia("(prefers-reduced-motion: reduce)").matches,
    ),
    [hover, H] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  function go(i: number) {
    const el = ref.current!;
    el.scrollTo({
      left: el.clientWidth * ((i + 3) % 3),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  useEffect(() => {
    if (!auto || hover) return;
    const h = setInterval(() => {
      if (
        !document.hidden &&
        ref.current?.getBoundingClientRect().top! < innerHeight &&
        ref.current?.getBoundingClientRect().bottom! > 0
      )
        go(active + 1);
    }, 6400);
    return () => clearInterval(h);
  }, [auto, hover, active]);
  return (
    <div
      className="gallery"
      aria-label="Как проходит поездка"
      onMouseEnter={() => H(true)}
      onMouseLeave={() => H(false)}
    >
      <div
        className="slides"
        ref={ref}
        tabIndex={0}
        onPointerDown={() => P(false)}
        onKeyDown={(e) => {
          if (["ArrowRight", "ArrowLeft"].includes(e.key)) {
            e.preventDefault();
            P(false);
            go(active + (e.key === "ArrowRight" ? 1 : -1));
          }
        }}
        onScroll={(e) =>
          A(
            Math.round(
              e.currentTarget.scrollLeft / e.currentTarget.clientWidth,
            ),
          )
        }
      >
        {features.map(([heading, body, media, alt], i) => (
          <article key={media} aria-label={String(i + 1) + " из 3"}>
            <div>
              <h3>{heading}</h3>
              <p>{body}</p>
            </div>
            <Photo name={media} alt={alt} />
          </article>
        ))}
      </div>
      <div className="playback">
        <button aria-label="Назад" onClick={() => go(active - 1)}>
          <ArrowLeft />
        </button>
        {features.map(([title], i) => (
          <button
            onClick={() => go(i)}
            aria-label={title}
            aria-current={active === i}
            key={i}
          >
            <i />
          </button>
        ))}
        <button aria-label="Далее" onClick={() => go(active + 1)}>
          <ArrowRight />
        </button>
        <button
          aria-label={auto ? "Пауза" : "Воспроизвести"}
          onClick={() => P(!auto)}
        >
          {auto ? <Pause /> : <Play />}
        </button>
      </div>
    </div>
  );
}
export default function Landing() {
  const [menu, M] = useState(false);
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".landing")!;
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((x) => {
          if (x.isIntersecting) x.target.classList.add("visible");
        }),
      { threshold: 0.12 },
    );
    root.querySelectorAll(".reveal").forEach((el) => observer.observe(el));
    const scroll = () => {
      root.style.setProperty("--shift", Math.min(scrollY * 0.04, 34) + "px");
      root.classList.toggle("scrolled", scrollY > 45);
    };
    scroll();
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", scroll);
    };
  }, []);
  return (
    <div className="landing">
      <div className="global">
        <div className="band row">
          <Brand />
          <nav className={menu ? "open" : ""} onClick={() => M(false)}>
            <Link to="/app">Расписание</Link>
            <Link to="/app/orders">Мои поездки</Link>
            <Link to="/app/driver">Водителю</Link>
            <Link to="/app/business">Перевозчикам</Link>
            <Link to="/app/profile">Войти</Link>
          </nav>
          <button
            className="burger plain"
            aria-label="Меню"
            onClick={() => M(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>
      </div>
      <div className="localnav">
        <div className="band row">
          <b>Междугородние поездки</b>
          <Link className="outline" to="/app/business">
            Перевозчикам
          </Link>
          <Link className="btn" to="/app">
            Найти рейс
          </Link>
        </div>
      </div>
      <main>
        <section className="hero">
          <div className="heroText">
            <div className="kicker">
              Астрахань <ArrowLeftRight size={20} /> Кизляр
            </div>
            <h1>Бронируйте места у водителей онлайн</h1>
            <p>Выберите междугородний рейс и место в салоне. Без звонков.</p>
          </div>
          <div className="product">
            <Photo
              main
              name="bus"
              alt="Серебристый междугородний микроавтобус"
            />
            <Phone main screen="cabin" alt="Выбрано место 7 на схеме салона" />
          </div>
          <div className="callout">
            <span>
              <b>Оплата при посадке</b>
              <small>Учебная версия</small>
            </span>
            <Link className="btn" to="/app">
              Выбрать рейс <ChevronRight size={14} />
            </Link>
          </div>
        </section>
        <nav className="anchors">
          <a href="#ride">Поездка</a>
          <a href="#ticket">Бронь</a>
          <a href="#crew">Водителю</a>
        </nav>
        <section className="mist" id="ride">
          <div className="band">
            <div className="row sectionTitle">
              <h2>До отправления.</h2>
              <Link to="/app">
                Найти рейс <ChevronRight size={17} />
              </Link>
            </div>
            <Carousel />
          </div>
        </section>
        <section className="editorial band reveal" id="ticket">
          <div>
            <div className="kicker">Мои поездки</div>
            <h2>
              Все детали
              <br />
              под рукой.
            </h2>
            <p>
              Место № 7, один чемодан и время отправления. Покажите водителю код
              пассажира и оплатите поездку при посадке.
            </p>
            <Link to="/app/orders">
              Открыть мои поездки <ChevronRight size={18} />
            </Link>
          </div>
          <Phone
            screen="ticket"
            alt="Подтверждённая учебная бронь места 7 с багажом"
          />
        </section>
        <section className="mist" id="crew">
          <div className="editorial band reverse reveal">
            <div>
              <div className="kicker">Водителю</div>
              <h2>
                Это же место.
                <br />В вашем списке.
              </h2>
              <p>
                Брони с сайта и по телефону попадают в одну ведомость. На
                стоянке отметьте посадку, оплату и выдачу багажа. Если сеть
                пропадёт, отметки сохранятся на телефоне.
              </p>
              <Link to="/app/driver">
                Открыть ведомость <ChevronRight size={18} />
              </Link>
            </div>
            <Phone screen="driver" alt="Место 7 в списке посадки водителя" />
          </div>
        </section>
        <section className="closing band reveal">
          <div className="kicker">Перевозчикам</div>
          <h2>Весь рейс на виду.</h2>
          <p>
            Настройте свой салон, назначьте водителя и откройте нужные места для
            пассажиров.
          </p>
          <Link className="btn" to="/app/business">
            Кабинет перевозчика
          </Link>
        </section>
      </main>
      <footer>
        <div className="band row">
          <Brand />
          <small>Демонстрация · все рейсы и организации вымышлены</small>
          <Link to="/app">Поиск рейсов</Link>
        </div>
      </footer>
    </div>
  );
}
