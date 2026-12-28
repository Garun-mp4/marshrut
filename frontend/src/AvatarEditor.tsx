import { useDecision } from "./Decision";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Camera, Plus, Minus, RotateCw, Undo2, Upload } from "lucide-react";
import { api } from "./net";
import { jpeg } from "./DriverCard";

const side = 512;
const initial = { x: 0, y: 0, zoom: 1, turn: 0 };
type Frame = typeof initial;
type Point = { x: number; y: number };
function clamp(n: number, b: number) {
  return Math.max(-b, Math.min(n, b));
}
function dimensions(img: HTMLImageElement, f: Frame) {
  const k = (side * f.zoom) / Math.min(img.naturalWidth, img.naturalHeight);
  return [img.naturalWidth * k, img.naturalHeight * k];
}
function gesture(points: Point[]) {
  const [a, b = a] = points;
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    d: Math.hypot(a.x - b.x, a.y - b.y),
  };
}
type Props = {
  image?: string;
  carrier: number;
  on: (id: string, data: string) => void;
  uploading: (v: boolean) => void;
};
export function AvatarEditor({ image, on, carrier, uploading }: Props) {
  const decide = useDecision();
  const input = useRef<HTMLInputElement>(null),
    modal = useRef<HTMLDialogElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement>(),
    [frame, F] = useState(initial),
    [drag, D] = useState(false),
    [busy, B] = useState(false),
    [error, E] = useState("");
  const points = useRef(new Map<number, Point>());
  const current = useRef(0);
  function close() {
    current.current++;
    points.current.clear();
    setImg(undefined);
    E("");
    F(initial);
    modal.current?.close();
  }
  async function choose(file?: File, src?: string) {
    if (busy || (!file && !src)) return;
    const seq = ++current.current;
    E("");
    if (
      file &&
      (file.size > 25 * 1024 * 1024 ||
        (file.type
          ? !file.type.startsWith("image/") || file.type.includes("svg")
          : !/\.(jpe?g|png|webp|heic|heif|avif)$/i.test(file.name)))
    ) {
      E("Выберите фотографию до 25 МБ в формате JPEG, PNG или WebP.");
      return;
    }
    const url = file ? URL.createObjectURL(file) : src!;
    try {
      const im = new Image();
      im.src = url;
      await im.decode();
      if (seq !== current.current) return;
      if (!im.naturalWidth || !im.naturalHeight) throw Error();
      setImg(im);
      F(initial);
      modal.current?.showModal();
    } catch {
      if (seq === current.current)
        E("Не удалось открыть фото. Попробуйте JPEG, PNG или WebP.");
    } finally {
      if (file) URL.revokeObjectURL(url);
    }
  }
  useEffect(() => {
    function over(e: DragEvent) {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        D(true);
      }
    }
    function leave(e: DragEvent) {
      if (!e.relatedTarget) D(false);
    }
    function drop(e: DragEvent) {
      e.preventDefault();
      D(false);
      choose(e.dataTransfer?.files[0]);
    }
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [busy]);
  useEffect(() => {
    if (!img || !canvas.current) return;
    const ctx = canvas.current.getContext("2d")!;
    const [w, h] = dimensions(img, frame);
    ctx.save();
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, side, side);
    ctx.translate(side / 2 + frame.x, side / 2 + frame.y);
    ctx.rotate((frame.turn * Math.PI) / 2);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  }, [img, frame]);
  function move(dx = 0, dy = 0, factor = 1) {
    if (!img || busy) return;
    F((old) => {
      const zoom = Math.max(1, Math.min(4, old.zoom * factor));
      const f = { ...old, zoom };
      let [w, h] = dimensions(img, f);
      if (f.turn % 2) [w, h] = [h, w];
      return {
        ...f,
        x: clamp((old.x * zoom) / old.zoom + dx, (w - side) / 2),
        y: clamp((old.y * zoom) / old.zoom + dy, (h - side) / 2),
      };
    });
  }
  function pan(e: PointerEvent<HTMLCanvasElement>) {
    const map = points.current;
    if (!map.has(e.pointerId)) return;
    const a = gesture([...map.values()]);
    map.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const b = gesture([...map.values()]);
    const k = side / e.currentTarget.clientWidth;
    move((b.x - a.x) * k, (b.y - a.y) * k, a.d ? b.d / a.d : 1);
  }
  async function save() {
    if (!canvas.current || busy) return;
    B(true);
    uploading(true);
    E("");
    try {
      const data = canvas.current.toDataURL("image/jpeg", 0.88).split(",")[1];
      const r = await api("work", { carrier, op: "photo", image: data });
      on(r.id, data);
      close();
    } catch {
      E(
        "Не удалось загрузить фото. Проверьте соединение и нажмите «Готово» ещё раз.",
      );
    } finally {
      B(false);
      uploading(false);
    }
  }
  return (
    <div className="portrait">
      {drag && (
        <div className="drop-cover">
          <Upload />
          Перетащите фото сюда
        </div>
      )}
      <input
        hidden
        ref={input}
        type="file"
        aria-label="Фото профиля"
        accept="image/*"
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <button
        className="photo-orb"
        type="button"
        aria-label={image ? "Изменить фото" : "Выбрать фото"}
        onClick={() =>
          image ? choose(undefined, jpeg(image)) : input.current?.click()
        }
      >
        {image ? (
          <img alt="Фото профиля" src={jpeg(image)} />
        ) : (
          <Camera size={30} strokeWidth={1.6} />
        )}
        <span>{image ? <Camera size={15} /> : <Plus size={18} />}</span>
      </button>
      {image ? (
        <div>
          <button className="plain" onClick={() => input.current?.click()}>
            Заменить
          </button>
          <button
            className="plain"
            onClick={async () => {
              if (
                await decide({
                  title: "Убрать фото?",
                  message:
                    "После сохранения профиля пассажиры перестанут видеть фотографию.",
                  accept: "Убрать фото",
                  danger: true,
                })
              )
                on("", "");
            }}
          >
            Удалить
          </button>
        </div>
      ) : (
        <small>
          Добавить фото
          <span className="drop-tip"> или перетащить на страницу</span>
        </small>
      )}
      {!img && error && <small role="alert">{error}</small>}
      <dialog
        ref={modal}
        className="cropper"
        aria-label="Редактор фото"
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) close();
        }}
      >
        <div className="row">
          <button className="plain" disabled={busy} onClick={close}>
            Отмена
          </button>
          <b>Фото</b>
          <button disabled={busy} onClick={save}>
            {busy ? "Загрузка…" : "Готово"}
          </button>
        </div>
        <div className="crop-mask">
          <canvas
            ref={canvas}
            width={side}
            height={side}
            tabIndex={0}
            aria-label="Перемещайте фото пальцем или клавишами со стрелками"
            onKeyDown={(e) => {
              const dir: Record<string, number[]> = {
                ArrowLeft: [-10, 0],
                ArrowRight: [10, 0],
                ArrowUp: [0, -10],
                ArrowDown: [0, 10],
              };
              if (dir[e.key]) {
                e.preventDefault();
                move(...dir[e.key]);
              }
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            }}
            onPointerMove={pan}
            onLostPointerCapture={(e) => points.current.delete(e.pointerId)}
          />
        </div>
        <small>Передвиньте фото внутри круга</small>
        <div className="row">
          <Minus size={16} />
          <input
            aria-label="Масштаб фото"
            type="range"
            min="1"
            max="4"
            step="0.01"
            value={frame.zoom}
            onChange={(e) => move(0, 0, +e.target.value / frame.zoom)}
          />
          <Plus size={16} />
        </div>
        <div className="actions">
          <button
            disabled={busy}
            className="plain"
            onClick={() => F({ ...initial, turn: (frame.turn + 1) % 4 })}
          >
            <RotateCw size={17} />
            Повернуть
          </button>
          <button disabled={busy} className="plain" onClick={() => F(initial)}>
            <Undo2 size={17} />
            Сбросить
          </button>
        </div>
        {img && error && <small role="alert">{error}</small>}
      </dialog>
    </div>
  );
}
