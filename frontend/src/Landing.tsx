import { useLayoutEffect, useRef, useState, type Ref } from "react";
import { Link, useLocation, useNavigationType } from "react-router-dom";
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { Brand, Navigation, SiteHeader } from "./ui";
import { LandingFilm, useLandingFilms } from "./LandingFilm";
import "./landing.css";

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

function SearchLink({ ref }: { ref?: Ref<HTMLAnchorElement> }) {
  return (
    <Link ref={ref} className="btn" to="/app">
      Найти рейс <ArrowRight size={18} aria-hidden />
    </Link>
  );
}

function OrdersLink() {
  return (
    <Link className="orders-link" to="/app/orders">
      Мои поездки
    </Link>
  );
}

export default function Landing() {
  const { hash, key, state } = useLocation();
  const main = useRef<HTMLElement>(null);
  const firstSearch = useRef<HTMLAnchorElement>(null);
  const lastSearch = useRef<HTMLAnchorElement>(null);
  const [pinned, setPinned] = useState(false);
  const films = useLandingFilms(main, !!state?.navigation);
  const navigation = useNavigationType();

  useLayoutEffect(() => {
    const first = firstSearch.current!;
    const last = lastSearch.current!;
    // Measure both ends, including jumps via history, a fragment or the End key.
    const update = () => {
      setPinned(
        first.getBoundingClientRect().bottom <= 0 &&
          last.getBoundingClientRect().bottom > window.innerHeight,
      );
    };
    const resize = new ResizeObserver(update);
    resize.observe(main.current!);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();
    return () => {
      resize.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  useLayoutEffect(() => {
    // Existing links to individual sections remain valid without the index.
    const target = ["#ride", "#ticket", "#crew"].includes(hash)
      ? document.getElementById(hash.slice(1))
      : null;
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView();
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
  }, [hash]);

  useLayoutEffect(() => {
    if (!hash && !state?.navigation && navigation !== "POP")
      window.scrollTo(0, 0);
  }, [hash, key, navigation, state]);

  return (
    <div className="landing" data-motion={films.motion}>
      <SiteHeader>
        <Navigation
          links={[
            ["Водителю", "/app/driver"],
            ["Перевозчикам", "/app/business"],
            ["Профиль", "/app/profile"],
          ]}
          account={<OrdersLink />}
        />
      </SiteHeader>
      <div className="demo-note">
        <strong>Учебная версия.</strong> Рейсы вымышлены, деньги не списываются.
      </div>
      <nav
        className="localnav"
        aria-label="Пассажирам"
        inert={!pinned || !!state?.navigation}
      >
        <div className="band row">
          <OrdersLink />
          <SearchLink />
        </div>
      </nav>
      <main ref={main}>
        <section className="hero">
          <div className="route-label">
            Астрахань <ArrowLeftRight size={20} aria-label="в обе стороны" />{" "}
            Кизляр
          </div>
          <h1>Бронируйте места у водителей онлайн</h1>
          <p>Выберите междугородний рейс и место в салоне. Без звонков.</p>
          <div className="hero-action">
            <SearchLink ref={firstSearch} />
          </div>
          <LandingFilm
            name="reveal"
            playback={films}
            alt="Микроавтобус на 16 мест. В салоне выделены соседние места 7 и 8."
          />
        </section>
        <section className="band" id="ride" tabIndex={-1}>
          <h2>Как забронировать места</h2>
          <article className="ride-story">
            <div>
              <h3>Время и место посадки</h3>
              <p>
                Выберите дату и откройте раздел «О рейсе». Там указаны местное
                время, адрес и способы оплаты.
              </p>
              <h3>Места рядом</h3>
              <p>
                Едете вдвоём? Укажите двух пассажиров и выберите на схеме два
                свободных места рядом.
              </p>
            </div>
            <LandingFilm
              name="seats"
              playback={films}
              alt="Выбраны два соседних места, № 7 и № 8. За двоих 2 900 ₽."
            />
          </article>
          <article className="ride-story">
            <div>
              <h3>Цена с багажом</h3>
              <p>
                Нажмите «Багаж» на схеме и добавьте чемодан к своему месту.
                Итоговая сумма обновится сразу.
              </p>
              <p className="example">
                Например, два места за 2 900 ₽ и чемодан за 150 ₽. Итого — 3 050
                ₽.
              </p>
            </div>
            <LandingFilm
              name="baggage"
              playback={films}
              alt="К месту № 7 добавлен один чемодан."
            />
          </article>
          <div className="booking-time">
            <h3>Как подтвердить бронь</h3>
            <p>
              Выбор на схеме ещё не закрепляет места. Нажмите «Продолжить» и
              войдите по коду с экрана. Когда появится таймер, места будут
              закреплены за вами на время оформления — до 10 минут.
            </p>
            <p>
              Укажите вымышленные данные, проверьте сумму и оплатите заказ в
              тестовом режиме. Дождитесь статуса{" "}
              <strong>«Бронь подтверждена»</strong>.
            </p>
          </div>
        </section>
        <section className="band ride-story" id="ticket" tabIndex={-1}>
          <div>
            <h2>Где найти билет</h2>
            <p>
              После подтверждения откройте «Мои поездки» с той же почтой. В
              билете есть адрес и ориентир для посадки, данные автобуса и имя
              водителя.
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
          <figure>
            <LandingFilm
              name="ticket"
              playback={films}
              alt="Бронь подтверждена. У мест 7 и 8 разные коды пассажиров."
            />
            <figcaption>
              Учебный пример. Места 7 и 8, один чемодан. У каждого пассажира
              свой код.
            </figcaption>
          </figure>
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
        <section id="crew" tabIndex={-1} aria-label="Для работы">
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
          <LandingFilm
            name="departure"
            playback={films}
            alt="Маршрутка готова к отправлению. Дверь закрыта, фары включены."
          />
          <SearchLink ref={lastSearch} />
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
        <small className="credits band">
          3D-модели{" "}
          <a href="https://sketchfab.com/3d-models/mercedes-benz-sprinter-152f62800be34652af0545487129ca2e">
            Mercedes-Benz Sprinter
          </a>{" "}
          · Savelliy 07 и{" "}
          <a href="https://sketchfab.com/3d-models/seat-8336f7cd7d1d438182d349e8e7bdb085">
            Seat
          </a>{" "}
          · shah_max. Лицензия{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
          Кузов, салон и обивка кресел изменены для MARSHRUT.
        </small>
      </footer>
    </div>
  );
}
