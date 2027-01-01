import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Armchair,
  ArrowUpRight,
  BusFront,
  CalendarDays,
  ChevronLeft,
  CircleCheck,
  Download,
  Info,
  MapPin,
  Phone,
  Printer,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Sheet } from "./TripDetails";
import { rub, stamp } from "./ui";
import type { TicketData, TicketSeat } from "./ticketData";
import "./ticket.css";

function TicketTools({ data }: { data: TicketData }) {
  const { state } = useLocation();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  async function save() {
    setSaving(true);
    setFailed(false);
    try {
      const { downloadTicket } = await import("./ticketPdf");
      await downloadTicket(data);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <div className="row ticket-tools">
        <h1>
          <Link
            to={
              state?.list === "history"
                ? "/app/orders?view=history"
                : "/app/orders"
            }
          >
            <ChevronLeft size={18} />
            Мои поездки
          </Link>
        </h1>
        <button className="soft" disabled={saving} onClick={save}>
          <Download size={17} />
          {saving ? "Готовим…" : "Скачать PDF"}
        </button>
        <button
          className="plain"
          title="Печать"
          aria-label="Печать"
          onClick={() => window.print()}
        >
          <Printer size={21} />
        </button>
      </div>
      {failed && (
        <p className="alert" role="alert">
          Не удалось скачать PDF. Нажмите «Печать» и выберите сохранение в PDF.
        </p>
      )}
    </>
  );
}

function Stub({
  seat: p,
  group,
  state,
}: {
  seat: TicketSeat;
  group: boolean;
  state: string;
}) {
  const [expanded, expand] = useState(false);
  const status = p.status !== state && p.status;
  return (
    <section className={"inset ticket-stub" + (p.active ? "" : " inactive")}>
      <div className="stub-body">
        <div className="row">
          <h3>
            <span>
              <Armchair size={16} />
              Место
            </span>{" "}
            № {p.seat}
          </h3>
          {p.code && (
            <div>
              <small>Код пассажира</small>
              <b title="Код пассажира">{p.code}</b>
            </div>
          )}
        </div>
        {p.ticket && <div className="stub-ticket">{p.ticket}</div>}
        <small>
          {p.bags}
          {group && <span className="stub-fare"> · {rub(p.fare)}</span>}
        </small>
        {(status || p.paid) && (
          <div className="stub-flags">
            {status && <span>{status}</span>}
            {p.paid && <span>Оплачено</span>}
          </div>
        )}
      </div>
      {p.active && p.code && (
        <>
          <button
            className="stub-qr"
            aria-label={"Увеличить код пассажира, место " + p.seat}
            aria-haspopup="dialog"
            onClick={(e) => {
              e.currentTarget.focus({ preventScroll: true });
              expand(true);
            }}
          >
            <QRCodeSVG
              value={p.code}
              size={88}
              level="M"
              role="img"
              aria-label={"QR-код пассажира, место " + p.seat}
              fgColor="#101b2c"
            />
          </button>
          {expanded && (
            <Sheet title={"Место № " + p.seat} close={() => expand(false)}>
              <div className="large-qr">
                <QRCodeSVG value={p.code} size={260} level="M" aria-hidden />
                <small>Код пассажира</small>
                <strong>{p.code}</strong>
                {p.ticket && <div>{p.ticket}</div>}
              </div>
            </Sheet>
          )}
        </>
      )}
    </section>
  );
}

export function Ticket({
  data: d,
  children,
  response,
}: {
  data: TicketData;
  children: ReactNode;
  response?: ReactNode;
}) {
  return (
    <>
      <TicketTools data={d} />
      <article className="boarding-pass" aria-label="Детали поездки">
        <div className="pass-route">
          <div className="row pass-date">
            <b>
              <CalendarDays size={16} />
              {d.from.day}
            </b>
            <span>{d.timing}</span>
          </div>
          {children}
        </div>
        <div className="pass-state row">
          <span className={d.active ? "valid" : ""}>
            {d.active ? <CircleCheck size={18} /> : <Info size={18} />}
            {d.state}
          </span>
          {d.code && (
            <div className="code">
              <small>Код брони</small>
              <strong>{d.code}</strong>
            </div>
          )}
        </div>
        {response}
        {d.cachedAt && (
          <p className="pass-copy">Сохранённая копия · {stamp(d.cachedAt)}</p>
        )}
        {d.seats.map((p) => (
          <Stub
            seat={p}
            group={d.seats.length > 1}
            state={d.state}
            key={p.id}
          />
        ))}
        <div className="pass-total">
          <div className="row">
            <b>
              {d.online
                ? "Оплачено онлайн"
                : d.confirmed
                  ? "К оплате при посадке"
                  : "Стоимость"}
            </b>
            <strong>{rub(d.due)}</strong>
          </div>
          {d.due !== d.total && (
            <small>Стоимость поездки · {rub(d.total)}</small>
          )}
        </div>
        <div className="pass-info">
          <a
            className="pass-stop"
            target="_blank"
            rel="noreferrer"
            href={
              "https://yandex.ru/maps/?text=" +
              encodeURIComponent(
                d.from.coords || d.from.city + ", " + d.from.address,
              )
            }
          >
            <MapPin size={20} />
            <span>
              <b>Место посадки</b>
              <small>{d.from.landmark || d.from.address}</small>
            </span>
            <span>
              На карте <ArrowUpRight size={15} />
            </span>
          </a>
          <div>
            <BusFront size={20} />
            <span>
              <b>{d.bus}</b>
              <small>Водитель · {d.driver}</small>
            </span>
          </div>
          <a href={"tel:" + d.contact.replace(/[^+0-9]/g, "")}>
            <Phone size={19} />
            <span>
              <b>{d.carrier}</b>
              <small>Диспетчер · {d.contact}</small>
            </span>
          </a>
        </div>
        <small className="pass-notice">{d.notice}</small>
      </article>
    </>
  );
}
