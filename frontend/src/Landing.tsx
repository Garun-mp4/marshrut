import { useLayoutEffect, useRef } from "react";
import { Link, useLocation, useNavigationType } from "react-router-dom";
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { Brand, Navigation } from "./ui";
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

function SearchLink() {
  return (
    <Link className="btn" to="/app">
      Найти рейс <ArrowRight size={18} aria-hidden />
    </Link>
  );
}

export default function Landing() {
  const { hash, key, state } = useLocation();
  const main = useRef<HTMLElement>(null);
  const films = useLandingFilms(main, !!state?.navigation);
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
    <div className="landing" data-motion={films.motion}>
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
      <main ref={main}>
        <section className="hero">
          <div className="route-label">
            Астрахань <ArrowLeftRight size={20} aria-label="в обе стороны" />{" "}
            Кизляр
          </div>
          <h1>Бронируйте места у водителей онлайн</h1>
          <p>Выберите междугородний рейс и место в салоне. Без звонков.</p>
          <LandingFilm
            name="reveal"
            playback={films}
            alt="Микроавтобус на 16 мест. В салоне выделены соседние места 7 и 8."
          />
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
                Например, два места за 2 900 ₽ и чемодан за 150 ₽. К оплате при
                посадке — 3 050 ₽.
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
              закреплены за вами на время оформления — до 5 минут.
            </p>
            <p>
              Укажите вымышленные данные, проверьте сумму и подтвердите заказ.
              Дождитесь статуса <strong>«Бронь подтверждена»</strong>.
            </p>
          </div>
        </section>
        <section className="band ride-story" id="ticket" tabIndex={-1}>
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
