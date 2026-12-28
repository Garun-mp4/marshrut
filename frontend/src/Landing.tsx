import { useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigationType } from "react-router-dom";
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { Brand, Navigation } from "./ui";
import "./landing.css";

const steps = [
  {
    image: "stop",
    title: "Время и место посадки",
    text: "Выберите дату и откройте раздел «О рейсе». Там указаны местное время, адрес и способы оплаты.",
  },
  {
    image: "seat",
    title: "Места рядом",
    text: "Едете с ребёнком? Укажите двух пассажиров. На схеме видно, есть ли два свободных места рядом.",
  },
  {
    image: "bag",
    title: "Цена с багажом",
    text: "На схеме нажмите «Багаж». Добавьте чемодан к своему месту и проверьте общую сумму до подтверждения.",
  },
];

const questions = [
  [
    "Что делать, если мест нет?",
    "Проверьте другую дату. Если у рейса есть «Лист ожидания», можно оставить заявку. Место не гарантировано. Если придёт предложение, завершите оформление до конца отсчёта.",
  ],
  [
    "Где проверить задержку или замену автобуса?",
    "Проверьте время в билете и уведомления в приложении. Если перевозчик предложил другое место, откройте поездку и примите предложение или откажитесь. До замены действует прежняя бронь.",
  ],
  [
    "Как отменить поездку?",
    "Проверьте срок отмены в разделе «О рейсе». В «Моих поездках» откройте заказ и нажмите «Отменить» у нужного места. Если перевозчик уже выдал билет, он должен подтвердить возврат. Если отмена недоступна, контакты диспетчера есть в билете.",
  ],
];

function SearchLink() {
  return (
    <Link className="btn" to="/app">
      Найти рейс <ArrowRight size={18} aria-hidden />
    </Link>
  );
}

function Preview() {
  const [bus, showBus] = useState(true);
  const [cabin, showCabin] = useState(true);
  if (!bus && !cabin) return null;
  return (
    <div className="product">
      {bus && (
        <img
          src="/media/bus960.webp"
          srcSet="/media/bus480.webp 480w, /media/bus960.webp 960w, /media/bus1760.webp 1760w"
          sizes="(max-width: 900px) 82vw, 760px"
          fetchPriority="high"
          alt=""
          onError={() => showBus(false)}
        />
      )}
      {cabin && (
        <div className="phone">
          <img
            src="/media/cabin.webp"
            width="568"
            height="960"
            alt="Пример схемы салона. Выбраны соседние места 7 и 8."
            onError={() => showCabin(false)}
          />
        </div>
      )}
    </div>
  );
}

function TicketExample() {
  const [available, show] = useState(true);
  return available ? (
    <figure>
      <img
        src="/media/ticket.webp"
        width="724"
        height="1120"
        loading="lazy"
        alt="Бронь подтверждена. У мест 7 и 8 разные коды пассажиров."
        onError={() => show(false)}
      />
      <figcaption>
        Учебный пример. Места 7 и 8, один чемодан. У каждого пассажира свой код.
      </figcaption>
    </figure>
  ) : null;
}

// Sample once per visit so a changing connection cannot restart the entrance.
function allowMotion() {
  const { hardwareConcurrency, deviceMemory, connection } =
    navigator as Navigator & {
      deviceMemory?: number;
      connection?: { saveData?: boolean; effectiveType?: string };
    };
  return !(
    hardwareConcurrency <= 2 ||
    (deviceMemory !== undefined && deviceMemory <= 2) ||
    connection?.saveData ||
    (connection?.effectiveType && connection.effectiveType !== "4g")
  );
}

export default function Landing() {
  const [motion] = useState(allowMotion);
  const { hash, key, state } = useLocation();
  const navigation = useNavigationType();
  const previous = useRef("");
  useLayoutEffect(() => {
    // The lazy route can mount after the browser has looked for the fragment.
    if (state?.navigation) return;
    const target = ["#ride", "#ticket", "#crew"].includes(hash)
      ? document.getElementById(hash.slice(1))
      : null;
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView();
      previous.current = hash;
      // Fonts can change the height above a direct link. On Back the browser
      // can also restore an old scroll offset after React has committed.
      let cancelled = false;
      document.fonts.ready.then(() => {
        requestAnimationFrame(() => {
          if (!cancelled && document.activeElement === target)
            target.scrollIntoView();
        });
      });
      return () => {
        cancelled = true;
      };
    }
    if (navigation === "POP") {
      // Back from a section should return keyboard users to its link.
      if (previous.current)
        document
          .querySelector<HTMLAnchorElement>(
            `.anchors a[href$="${previous.current}"]`,
          )
          ?.focus({ preventScroll: true });
    } else {
      window.scrollTo(0, 0);
    }
    previous.current = "";
  }, [hash, key, state, navigation]);

  return (
    <div className="landing" data-motion={motion}>
      <div className="demo-note">
        <strong>Учебная версия.</strong> Рейсы вымышлены, билеты не продаются.
      </div>
      <header className="global">
        <div className="band row">
          <Brand />
          <Navigation
            links={[
              ["Расписание", "/app"],
              ["Мои поездки", "/app/orders"],
              ["Водителю", "/app/driver"],
              ["Перевозчикам", "/app/business"],
              ["Профиль", "/app/profile"],
            ]}
          />
        </div>
      </header>
      <nav className="localnav" aria-label="Пассажирам">
        <div className="band row">
          <b>Междугородние поездки</b>
          <Link className="orders-link" to="/app/orders">
            Мои поездки
          </Link>
          <Link className="btn" to="/app">
            Найти рейс
          </Link>
        </div>
      </nav>
      <main>
        <section className="hero">
          <div className="route-label">
            Астрахань <ArrowLeftRight size={20} aria-label="в обе стороны" />{" "}
            Кизляр
          </div>
          <h1>Выберите места в маршрутке</h1>
          <p>Сравните рейсы, найдите места рядом и узнайте цену с багажом.</p>
          <Preview />
          <div className="hero-action">
            <b>Оплата при посадке</b>
            <SearchLink />
          </div>
        </section>
        <nav className="anchors band" aria-label="На этой странице">
          <Link to="#ride">Как забронировать</Link>
          <Link to="#ticket">Билет</Link>
          <Link to="#crew">Для работы</Link>
        </nav>
        <section className="mist" id="ride" tabIndex={-1}>
          <div className="band">
            <h2>Как забронировать места</h2>
            <div className="ride-steps">
              {steps.map(({ image, title, text }) => (
                <article key={image}>
                  <img
                    src={`/media/${image}320.webp`}
                    alt=""
                    loading="lazy"
                    onError={(e) => {
                      e.currentTarget.hidden = true;
                    }}
                  />
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              ))}
            </div>
            <div className="booking-time">
              <h3>Как подтвердить бронь</h3>
              <p>
                Выбор на схеме ещё не закрепляет места. Нажмите «Продолжить» и
                войдите по коду с экрана. Когда появится таймер, места будут
                закреплены за вами на время оформления — до 5 минут.
              </p>
              <p>
                Укажите вымышленные данные, проверьте сумму и подтвердите заказ.
                Дождитесь статуса <strong>«Бронь подтверждена»</strong>.
              </p>
            </div>
          </div>
        </section>
        <section className="band" id="ticket" tabIndex={-1}>
          <div>
            <h2>Где найти билет</h2>
            <p>
              После подтверждения откройте «Мои поездки» под тем же номером
              телефона. В билете есть адрес и ориентир для посадки, данные
              автобуса и имя водителя.
            </p>
            <p>
              Покажите водителю QR-код или код пассажира у своего места. Код
              брони для этого не подходит.
            </p>
            <p>
              Скачайте билет в PDF, чтобы открыть его без сети. Перед выездом
              проверьте изменения онлайн.
            </p>
            <Link className="btn" to="/app/orders">
              Открыть мои поездки <ChevronRight size={18} aria-hidden />
            </Link>
          </div>
          <TicketExample />
        </section>
        <section className="questions band">
          <h2>Вопросы о поездке</h2>
          {questions.map(([title, text]) => (
            <details key={title}>
              <summary>
                {title}
                <ChevronDown size={20} aria-hidden />
              </summary>
              <p>{text}</p>
            </details>
          ))}
        </section>
        <section
          className="mist"
          id="crew"
          tabIndex={-1}
          aria-label="Для работы"
        >
          <div className="band">
            <div>
              <h2>Водителю</h2>
              <p>
                Войдите как водитель и выберите назначенный рейс. В ведомости
                можно сверить код пассажира, отметить посадку и оплату.
              </p>
              <Link to="/app/driver">
                Рейсы водителя <ChevronRight size={18} aria-hidden />
              </Link>
            </div>
            <div>
              <h2>Перевозчикам</h2>
              <p>
                После входа подайте заявку на подключение вымышленной компании
                или откройте кабинет, если у вас уже есть доступ.
              </p>
              <Link to="/app/business">
                Подключить компанию <ChevronRight size={18} aria-hidden />
              </Link>
            </div>
          </div>
        </section>
        <section className="closing band">
          <h2>На какую дату ищете рейс?</h2>
          <SearchLink />
        </section>
      </main>
      <footer>
        <div className="band row">
          <Brand />
          <small>
            Учебная версия. Используйте только вымышленные данные. Реальных
            платежей нет.
          </small>
        </div>
      </footer>
    </div>
  );
}
