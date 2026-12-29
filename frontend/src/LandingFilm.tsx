import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Pause, Play, RotateCcw } from "lucide-react";

const connection = (
  navigator as Navigator & {
    connection?: EventTarget & {
      saveData?: boolean;
      effectiveType?: string;
      downlink?: number;
      rtt?: number;
    };
  }
).connection;
const still = matchMedia(
  "(prefers-reduced-motion: reduce), (update: slow), (update: none)",
);
const narrow = matchMedia("(max-width: 759px)");

function allowMotion() {
  const { hardwareConcurrency, deviceMemory } = navigator as Navigator & {
    deviceMemory?: number;
  };
  return !(
    still.matches ||
    hardwareConcurrency <= 2 ||
    (deviceMemory !== undefined && deviceMemory <= 4) ||
    connection?.saveData ||
    (connection?.effectiveType && connection.effectiveType !== "4g") ||
    (connection?.downlink !== undefined && connection.downlink < 3) ||
    (connection?.rtt !== undefined && connection.rtt >= 350)
  );
}

// One decoder for the whole page. A quick scroll should not start five downloads.
export function useLandingFilms(
  root: RefObject<HTMLElement | null>,
  menuOpen: boolean,
) {
  const [motion, setMotion] = useState(allowMotion);
  const [active, setActive] = useState<string>();
  const stop = useCallback(() => setMotion(false), []);
  useEffect(() => {
    if (!motion || menuOpen || !window.IntersectionObserver) return;
    const visible = new Map<Element, number>();
    let timer: number;
    function select() {
      clearTimeout(timer);
      let next: string | undefined;
      let best = 0;
      for (const [el, portion] of visible) {
        if (portion > best && !document.hidden) {
          next = el.getAttribute("data-film")!;
          best = portion;
        }
      }
      setActive((current) => (current === next ? current : undefined));
      if (next) timer = window.setTimeout(() => setActive(next), 220);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (
            entry.intersectionRatio >= 0.55 ||
            entry.intersectionRect.height >= 240
          )
            visible.set(entry.target, entry.intersectionRatio);
          else visible.delete(entry.target);
        }
        select();
      },
      {
        rootMargin: "-56px 0px 0px",
        threshold: [0, 0.25, 0.4, 0.55, 0.75, 0.9, 1],
      },
    );
    root.current
      ?.querySelectorAll("[data-film]")
      .forEach((el) => observer.observe(el));
    const check = () => {
      if (!allowMotion()) stop();
    };
    still.addEventListener("change", check);
    connection?.addEventListener?.("change", check);
    document.addEventListener("visibilitychange", select);
    window.addEventListener("offline", stop);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      setActive(undefined);
      still.removeEventListener("change", check);
      connection?.removeEventListener?.("change", check);
      document.removeEventListener("visibilitychange", select);
      window.removeEventListener("offline", stop);
    };
  }, [root, motion, menuOpen, stop]);
  return { active: motion && !menuOpen ? active : undefined, motion, stop };
}

const labels = {
  reveal: "Салон маршрутки",
  seats: "Выбор мест",
  baggage: "Добавление багажа",
  ticket: "Билет и посадка",
  departure: "Отправление",
};

type Props = {
  name: keyof typeof labels;
  alt: string;
  playback: ReturnType<typeof useLandingFilms>;
};

type Status = "idle" | "playing" | "paused" | "ended" | "replay";

export function LandingFilm({ name, alt, playback }: Props) {
  const [poster, setPoster] = useState("");
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const ref = useRef<HTMLVideoElement>(null);
  const bus = name === "reveal" || name === "departure";
  const path = "/media/ride/" + name;
  const { stop, active } = playback;
  const load = active === name && !!poster && status !== "replay" && !failed;

  useEffect(() => {
    if (!load) return;
    const video = ref.current!;
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    // Buffer the whole short clip before replacing the poster. Cancel on exit.
    const timeout = window.setTimeout(stop, 3500);
    async function start() {
      try {
        if (!video.canPlayType("video/mp4")) return stop();
        const response = await fetch(poster.replace(/\.webp$/, ".mp4"), {
          signal,
          priority: "low",
        });
        if (!response.ok) return stop();
        const file = await response.blob();
        if (signal.aborted) return;
        url = URL.createObjectURL(file);
        video.src = url;
        await video.play();
      } catch {
        if (!signal.aborted) stop();
      } finally {
        clearTimeout(timeout);
      }
    }
    void start();
    return () => {
      clearTimeout(timeout);
      controller.abort();
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (url) URL.revokeObjectURL(url);
      // Don't re-download or resume a paused scene just because it came back into view.
      setStatus((previous) => (previous === "idle" ? "idle" : "replay"));
    };
  }, [load, poster, stop]);

  if (failed) return null;
  const playing = status === "playing";
  const paused = status === "paused";
  const action = playing
    ? "Приостановить"
    : paused
      ? "Продолжить"
      : "Повторить";
  const Icon = playing ? Pause : paused ? Play : RotateCcw;
  return (
    <div className="ride-film" data-film={name}>
      <picture>
        <source
          media={narrow.media}
          srcSet={path + "-small.webp"}
          width="800"
          height={bus ? 600 : 800}
        />
        <img
          src={path + ".webp"}
          alt={alt}
          width="1280"
          height="720"
          loading={name === "reveal" ? "eager" : "lazy"}
          fetchPriority={name === "reveal" ? "high" : "low"}
          onLoad={(e) => setPoster(e.currentTarget.currentSrc)}
          onError={() => setFailed(true)}
        />
      </picture>
      {load && (
        <video
          ref={ref}
          muted
          playsInline
          aria-hidden="true"
          disablePictureInPicture
          data-ready={playing || paused}
          onPlaying={() => setStatus("playing")}
          onEnded={() => setStatus("ended")}
          onError={stop}
          onTimeUpdate={({ currentTarget }) => {
            const quality = currentTarget.getVideoPlaybackQuality?.();
            if (
              quality &&
              quality.totalVideoFrames >= 45 &&
              quality.droppedVideoFrames > quality.totalVideoFrames * 0.1
            )
              stop();
          }}
        />
      )}
      {status !== "idle" && playback.motion && (
        <button
          type="button"
          aria-label={action + " анимацию «" + labels[name] + "»"}
          onClick={(e) => {
            const video = ref.current;
            if (!video) {
              e.currentTarget.parentElement?.scrollIntoView({
                block: "center",
              });
              setStatus("idle");
            } else if (playing) {
              video.pause();
              setStatus("paused");
            } else void video.play().catch(stop);
          }}
        >
          <Icon size={19} aria-hidden />
        </button>
      )}
    </div>
  );
}
