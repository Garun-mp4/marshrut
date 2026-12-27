import { useState } from "react";
import { Camera, UserRound } from "lucide-react";
import { type Data, api } from "./net";
import { useData, Wait } from "./ui";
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
export function Reviews({ data }: any) {
  const list = data.reviews as Data[];
  return (
    <div className="stack">
      <b>
        {list.length
          ? "★ " +
            (list.reduce((v, r) => v + r.score, 0) / list.length).toFixed(1) +
            " из 5 · " +
            list.length +
            " отзывов"
          : "Пока нет оценок"}
      </b>
      {list.map((r, i) => (
        <div className="inset" key={i}>
          <b>★ {r.score}</b>
          <p>{r.text}</p>
        </div>
      ))}
      <small>
        Только опубликованные отзывы о реальных поездках. Учебные рейсы не
        учитываются.
      </small>
    </div>
  );
}
export function DriverCard({ data }: any) {
  return (
    <div className="stack">
      <div className="row">
        <div className="avatar">
          {data.avatar ? <img alt="" src={jpeg(data.avatar)} /> : <UserRound />}
        </div>
        <div className="grow">
          <small>Ваш водитель</small>
          <h3>{data.name}</h3>
          {data.years != null && <small>Стаж вождения · {data.years} г.</small>}
        </div>
      </div>
      {data.about && <p>{data.about}</p>}
      <div className="actions">
        {data.phone && <a href={"tel:+" + data.phone}>+{data.phone}</a>}
        {data.telegram && (
          <a href={"https://t.me/" + data.telegram}>@{data.telegram}</a>
        )}
      </div>
      <Reviews data={data} />
    </div>
  );
}
export function PassengerDriver({ trip }: any) {
  const q = useData("driver-card?trip=" + trip);
  if (!q.data) return <Wait q={q} />;
  return (
    <div className="stack">
      {q.data.vehiclePhoto && (
        <img
          src={jpeg(q.data.vehiclePhoto)}
          alt="Автобус рейса"
          className="full"
        />
      )}
      <DriverCard data={q.data} />
    </div>
  );
}
