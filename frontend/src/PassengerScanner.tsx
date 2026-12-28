import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Keyboard } from "lucide-react";
import { Sheet } from "./Sheet";

async function decode(
  source: CanvasImageSource,
  width: number,
  height: number,
) {
  const { default: read } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const ratio = Math.min(1, 1100 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return read(frame.data, frame.width, frame.height)?.data.trim().toUpperCase();
}

type Props = {
  close: () => void;
  manual: () => void;
  find: (value: string) => boolean;
};
export function PassengerScanner({ close, manual, find }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [camera, start] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const available = !!navigator.mediaDevices?.getUserMedia;
  const current = useRef(find);
  useEffect(() => {
    current.current = find;
  }, [find]);
  function check(code?: string) {
    if (!code)
      fail("Код не распознан. Попробуйте снять ближе или введите его вручную.");
    else if (!/^[A-F0-9]{6}$/.test(code))
      fail(
        "Это не код пассажира. Попросите открыть QR-код рядом с номером места.",
      );
    else if (!current.current(code))
      fail("Код не найден в ведомости. Проверьте рейс и дату.");
  }
  useEffect(() => {
    if (!camera) return;
    let ended = false,
      timer: number,
      stream: MediaStream | undefined;
    const element = video.current!;
    function stop() {
      stream?.getTracks().forEach((t) => t.stop());
      window.clearTimeout(timer);
    }
    function failed() {
      if (!ended) {
        stop();
        start(false);
        fail(
          "Камера недоступна. Проверьте разрешение или выберите фото билета.",
        );
      }
    }
    async function scan() {
      if (ended) return;
      try {
        if (element.readyState >= 2 && element.videoWidth) {
          const code = await decode(
            element,
            element.videoWidth,
            element.videoHeight,
          );
          if (ended) return;
          if (code) {
            stop();
            start(false);
            check(code);
            return;
          }
        }
        timer = window.setTimeout(scan, 260);
      } catch {
        failed();
      }
    }
    async function run() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
          },
        });
        if (ended) return stop();
        element.srcObject = stream;
        await element.play();
        if (!ended) await scan();
      } catch {
        failed();
      }
    }
    const hide = () => {
      if (document.hidden) start(false);
    };
    document.addEventListener("visibilitychange", hide);
    run();
    return () => {
      ended = true;
      stop();
      element.srcObject = null;
      document.removeEventListener("visibilitychange", hide);
    };
  }, [camera]);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function upload(file: File) {
    setBusy(true);
    fail("");
    try {
      if (file.size > 16 * 1024 * 1024) {
        fail("Выберите фотографию до 16 МБ.");
        return;
      }
      const bitmap = await createImageBitmap(file);
      try {
        const code = await decode(bitmap, bitmap.width, bitmap.height);
        if (mounted.current) check(code);
      } finally {
        bitmap.close();
      }
    } catch {
      fail(
        "Не удалось открыть фото. Выберите другое изображение или введите код.",
      );
    } finally {
      setBusy(false);
    }
  }
  const file = useRef<HTMLInputElement>(null);
  return (
    <Sheet title="Найти пассажира" close={close}>
      <p>
        Откройте QR-код рядом с местом в билете. Сканирование только найдёт
        пассажира в списке.
      </p>
      {camera && (
        <video ref={video} playsInline muted className="scan-preview" />
      )}
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {available && (
        <button
          disabled={busy}
          onClick={() => {
            fail("");
            start(!camera);
          }}
        >
          <Camera size={19} />
          {camera ? "Остановить камеру" : "Включить камеру"}
        </button>
      )}
      {!camera && (
        <>
          <input
            hidden
            aria-label="Фото билета"
            type="file"
            accept="image/*"
            ref={file}
            onChange={(e) => {
              const image = e.target.files?.[0];
              e.target.value = "";
              if (image) upload(image);
            }}
          />
          <button
            disabled={busy}
            className={available ? "soft" : ""}
            onClick={() => file.current?.click()}
          >
            <ImagePlus size={19} />
            {busy ? "Проверяем…" : "Выбрать фото билета"}
          </button>
          <small>
            {!available && "Прямой доступ к камере недоступен. "}Фото
            обрабатывается на устройстве и не отправляется на сервер.
          </small>
        </>
      )}
      <button className="plain" onClick={manual}>
        <Keyboard size={19} />
        Ввести код вручную
      </button>
    </Sheet>
  );
}
