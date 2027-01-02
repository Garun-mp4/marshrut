import { useLayoutEffect, useRef } from "react";
import { Link, useLocation, useNavigationType } from "react-router-dom";
import {
  Armchair,
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  Download,
  MapPin,
  QrCode,
  Ticket,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Brand, Tag, Times } from "./design";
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

function BookingSteps() {
  return (
    <article className="booking-time">
      <h3>Как подтвердить бронь</h3>
      <ol className="booking-steps" role="list">
        <li>
          <span className="step-number">1</span>
          <h4>Войдите в аккаунт</h4>
          <p>Нажмите «Продолжить». Если вы здесь впервые, создайте аккаунт.</p>
          <strong className="booking-warning">
            <CircleAlert size={18} aria-hidden />
            Выбор не закрепляет места
          </strong>
        </li>
        <li>
          <span className="step-number">2</span>
          <h4>Введите данные</h4>
          <p>
            Таймер означает, что места за вами. Укажите вымышленные данные
            пассажиров.
          </p>
          <strong className="booking-limit">
            <Clock3 size={18} aria-hidden />
            До 10 минут на оформление
          </strong>
        </li>
        <li>
          <span className="step-number">3</span>
          <h4>Оплатите заказ</h4>
          <p>Проверьте сумму. После тестовой оплаты дождитесь подтверждения.</p>
          <Tag state="active">Бронь подтверждена</Tag>
        </li>
      </ol>
    </article>
  );
}

const exampleTrip = {
  a: 0,
  b: 1,
  stops: [
    {
      city: "Астрахань",
      at: "2027-07-18T09:30:00+04:00",
      zone: "Europe/Astrakhan",
    },
    { city: "Кизляр", at: "2027-07-18T13:20:00+03:00", zone: "Europe/Moscow" },
  ],
};
const exampleCode = "FCC420";

function TicketGuide() {
  return (
    <section className="band" id="ticket" tabIndex={-1}>
      <div>
        <h2>Где найти билет</h2>
        <p>
          После подтверждения откройте «Мои поездки» с той же почтой, что и при
          бронировании.
        </p>
        <Link className="btn" to="/app/orders">
          Открыть мои поездки <ChevronRight size={18} aria-hidden />
        </Link>
        <ul className="ticket-tips" role="list">
          <li>
            <MapPin size={20} aria-hidden />В билете есть адрес и ориентир для
            посадки, данные автобуса и имя водителя.
          </li>
          <li>
            <Download size={20} aria-hidden />
            Сохраните PDF на случай потери связи. Перед выездом проверьте
            изменения онлайн.
          </li>
          <li>
            <QrCode size={20} aria-hidden />
            <span>
              Покажите водителю <b>QR‑код или код пассажира</b> для своего
              места.
            </span>
          </li>
        </ul>
      </div>
      <figure className="ticket-example">
        <div className="boarding-pass">
          <div className="pass-route">
            <div className="example-label">
              <Ticket size={18} aria-hidden />
              Учебный пример
            </div>
            <Times t={exampleTrip} compact />
          </div>
          <div className="example-stub">
            <div>
              <b>
                <Armchair size={20} aria-hidden /> Место № 7
              </b>
              <small>Код пассажира</small>
              <strong>{exampleCode}</strong>
            </div>
            <QRCodeSVG
              value={exampleCode}
              size={112}
              level="M"
              role="img"
              aria-label="Пример QR-кода пассажира, место 7"
              fgColor="var(--ink)"
            />
          </div>
        </div>
        <figcaption>
          <CircleAlert size={18} aria-hidden />
          Код брони для посадки не подходит
        </figcaption>
      </figure>
    </section>
  );
}

export default function Landing() {
  const { hash, key, state } = useLocation();
  const main = useRef<HTMLElement>(null);
  const films = useLandingFilms(main, !!state?.navigation);
  const navigation = useNavigationType();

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
      <div className="demo-note">
        <strong>Учебная версия.</strong> Рейсы вымышлены, деньги не списываются.
      </div>
      <main ref={main}>
        <section className="hero">
          <div className="route-label">
            Астрахань <ArrowLeftRight size={20} aria-label="в обе стороны" />{" "}
            Кизляр
          </div>
          <h1>Бронируйте места у водителей онлайн</h1>
          <p>Выберите междугородний рейс и место в салоне. Без звонков.</p>
          <div className="hero-action">
            <SearchLink />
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
          <BookingSteps />
        </section>
        <TicketGuide />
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
              <h2>Для водителей</h2>
              <p>
                Войдите как водитель и выберите назначенный рейс. В ведомости
                можно сверить код пассажира, отметить посадку и оплату.
              </p>
              <Link to="/app/driver">
                Рейсы водителя <ChevronRight size={18} aria-hidden />
              </Link>
            </div>
            <div>
              <h2>Для компаний</h2>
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
