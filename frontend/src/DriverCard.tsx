import { useState } from "react";
import { yearsLabel, phoneLabel, plural, criteria } from "./profileTools";
import {
  Camera,
  ChevronRight,
  UserRound,
  Star,
  MessageSquareText,
  Phone,
  Send,
  CircleGauge as SteeringWheel,
} from "lucide-react";
import { type Data, api } from "./net";
import { useData, Wait } from "./ui";
import { Sheet } from "./Sheet";
export const jpeg = (s: string) => "data:image/jpeg;base64," + s;
export function PhotoInput({ image, on, carrier, label, uploading }: any) {
  const [state, S] = useState("");
  async function choose(file?: File) {
    if (!file) return;
    uploading(true);
    S("Загружаем…");
    try {
      const im = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const k = Math.min(1, 800 / Math.max(im.width, im.height));
      canvas.width = Math.round(im.width * k);
      canvas.height = Math.round(im.height * k);
      canvas.getContext("2d")!.drawImage(im, 0, 0, canvas.width, canvas.height);
      im.close();
      const data = canvas.toDataURL("image/jpeg", 0.76).split(",")[1];
      const r = await api("work", { carrier, op: "photo", image: data });
      on(r.id, data);
      S("");
    } catch {
      S("Фото не загружено. Проверьте сеть или выберите другое изображение.");
    } finally {
      uploading(false);
    }
  }
  return (
    <div className="stack">
      {image && <img className="work-photo" src={jpeg(image)} alt={label} />}
      <label className="pick-photo">
        <Camera size={19} />
        {label}
        <input
          disabled={state === "Загружаем…"}
          type="file"
          accept="image/*"
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      {state && <small role="status">{state}</small>}
      {image && (
        <button type="button" className="plain" onClick={() => on("", "")}>
          Убрать фото
        </button>
      )}
    </div>
  );
}
function Stars({ score }: { score: number }) {
  return (
    <span
      className="stars"
      role="img"
      aria-label={formatScore(score) + " из 5"}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i}>
          <Star size={16} />
          <Star
            size={16}
            fill="currentColor"
            style={{
              clipPath:
                "inset(0 " +
                100 * Math.min(1, Math.max(0, i - score)) +
                "% 0 0)",
            }}
          />
        </span>
      ))}
    </span>
  );
}
export const formatScore = (v: number) =>
  v.toLocaleString("ru", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
const mean = (numbers: number[]) =>
  numbers.reduce((v, n) => v + n, 0) / numbers.length;
export function driverScore(list: Data[]) {
  return list.length ? mean(list.map((r) => r.score)) : null;
}
export function Reviews({ data }: any) {
  const list = data.reviews as Data[];
  const [expanded, expand] = useState(false);
  if (!list.length)
    return (
      <div className="empty-reviews">
        <MessageSquareText size={23} />
        <div>
          <b>Пока нет отзывов</b>
          <small>
            Здесь появятся оценки пассажиров после реальных поездок.
          </small>
        </div>
      </div>
    );
  const score = driverScore(list)!;
  const comments = list.filter((x) => x.text?.trim());
  return (
    <section className="driver-reviews">
      <div className="score-head">
        <strong>{formatScore(score)}</strong>
        <div>
          <Stars score={score} />
          <small>
            {list.length} {plural(list.length, ["оценка", "оценки", "оценок"])}
          </small>
        </div>
      </div>
      <details>
        <summary>Оценки по категориям</summary>
        {criteria.map((label, i) => {
          const values = list.map((r) => r.ratings?.[i]).filter(Boolean);
          if (!values.length)
            return <small key={label}>{label} · нет оценок</small>;
          const avg = mean(values);
          return (
            <div key={label} className="score-line">
              <span>{label}</span>
              <span
                role="meter"
                aria-valuemin={0}
                aria-valuemax={5}
                aria-valuenow={Number(avg.toFixed(1))}
                aria-label={label}
              >
                <span style={{ width: avg * 20 + "%" }} />
              </span>
              <b>{formatScore(avg)}</b>
            </div>
          );
        })}
      </details>
      {comments.slice(0, expanded ? comments.length : 2).map((r, i) => (
        <blockquote key={i}>
          <Stars score={r.score} />
          <p>{r.text}</p>
        </blockquote>
      ))}
      {comments.length > 2 && (
        <button className="plain" onClick={() => expand(!expanded)}>
          {expanded ? "Свернуть" : "Все отзывы · " + comments.length}
        </button>
      )}
      <small>Только опубликованные оценки за реальные поездки.</small>
    </section>
  );
}
export function DriverCard({ data }: any) {
  return (
    <section className="driver-public">
      <div className="driver-bio">
        <div className="portrait-view">
          {data.avatar ? (
            <img alt="" src={jpeg(data.avatar)} />
          ) : (
            <UserRound size={36} />
          )}
        </div>
        <small>Ваш водитель</small>
        <h3>{data.name}</h3>
        {data.years != null && (
          <span className="tenure">
            <SteeringWheel size={16} />
            {yearsLabel(data.years)} за рулём
          </span>
        )}
        {data.about && <p>{data.about}</p>}
        {(data.phone || data.telegram) && (
          <div className="contact-actions">
            {data.phone && (
              <a href={"tel:+" + data.phone}>
                <Phone size={17} />
                {phoneLabel(data.phone)}
              </a>
            )}
            {data.telegram && (
              <a href={"https://t.me/" + data.telegram}>
                <Send size={17} />@{data.telegram}
              </a>
            )}
          </div>
        )}
      </div>
      <Reviews data={data} />
    </section>
  );
}
export function useTripDriver(t: Data) {
  return useData(
    "driver-card?trip=" +
      t.id +
      "&driver=" +
      t.driverId +
      "&vehicle=" +
      t.vehicleId,
  );
}
export function DriverButton({
  query: q,
  name,
  showBus = false,
}: {
  query: ReturnType<typeof useTripDriver>;
  name: string;
  showBus?: boolean;
}) {
  const [visible, open] = useState(false);
  const d = q.data;
  const score = d && driverScore(d.reviews ?? []);
  return (
    <>
      <button
        className="detail-link"
        title="Профиль водителя"
        aria-haspopup="dialog"
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true });
          open(true);
        }}
      >
        <span className="driver-icon">
          {d?.avatar ? (
            <img alt="" src={jpeg(d.avatar)} />
          ) : (
            <UserRound size={25} />
          )}
        </span>
        <span>
          <small>
            Водитель
            {d?.years != null && " · стаж " + yearsLabel(d.years)}
          </small>
          <b>{d?.name || name}</b>
        </span>
        <span className="driver-score">
          <Star size={15} fill={score ? "currentColor" : "none"} />
          {score
            ? formatScore(score)
            : d
              ? "Нет оценок"
              : q.isError || q.isPaused
                ? "Нет данных"
                : "…"}
        </span>
        <ChevronRight size={18} />
      </button>

      {visible && (
        <Sheet title="Профиль водителя" close={() => open(false)}>
          {d ? (
            <>
              <DriverCard data={d} />
              {showBus && d.vehiclePhoto && (
                <img
                  src={jpeg(d.vehiclePhoto)}
                  alt="Автобус рейса"
                  className="bus-photo"
                />
              )}
            </>
          ) : (
            <Wait q={q} />
          )}
        </Sheet>
      )}
    </>
  );
}
