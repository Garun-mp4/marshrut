import { Play } from "lucide-react";
import { Button } from "./design/controls";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

const connection = (
  navigator as Navigator & {
    connection?: EventTarget & {
      saveData?: boolean;
    };
  }
).connection;
const still = matchMedia(
  "(prefers-reduced-motion: reduce), (update: slow), (update: none)",
);
const narrow = matchMedia("(max-width: 759px)");

function allowMotion() {
  // Network and CPU estimates are noisy on phones. Observe actual buffering
  // per scene instead of disabling every clip for the rest of the visit.
  return !(
    still.matches ||
    !window.IntersectionObserver ||
    !navigator.onLine ||
    connection?.saveData
  );
}

// Only the most visible scene can start. Scrolling past it does not stop playback.
export function useLandingFilms(
  root: RefObject<HTMLElement | null>,
  menuOpen: boolean,
) {
  const [motion, setMotion] = useState(allowMotion);
  const [candidate, setCandidate] = useState<string>();
  const [finished, setFinished] = useState<string[]>([]);
  const finish = useCallback((name: string) => {
    setFinished((names) => (names.includes(name) ? names : [...names, name]));
  }, []);
  useEffect(() => {
    const check = () => setMotion(allowMotion());
    still.addEventListener("change", check);
    connection?.addEventListener?.("change", check);
    window.addEventListener("offline", check);
    window.addEventListener("online", check);
    return () => {
      still.removeEventListener("change", check);
      connection?.removeEventListener?.("change", check);
      window.removeEventListener("offline", check);
      window.removeEventListener("online", check);
    };
  }, []);
  useEffect(() => {
    if (!motion || menuOpen) return;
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
      setCandidate((current) => (current === next ? current : undefined));
      if (next) timer = window.setTimeout(() => setCandidate(next), 220);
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
    root.current?.querySelectorAll("[data-film]").forEach((el) => {
      if (!finished.includes(el.getAttribute("data-film")!))
        observer.observe(el);
    });
    document.addEventListener("visibilitychange", select);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      setCandidate(undefined);
      document.removeEventListener("visibilitychange", select);
    };
  }, [root, motion, menuOpen, finished]);
  return {
    candidate: motion && !menuOpen ? candidate : undefined,
    motion,
    finish,
    finished,
  };
}

type Props = {
  name: "reveal" | "seats" | "baggage" | "ticket" | "departure";
  alt: string;
  playback: ReturnType<typeof useLandingFilms>;
};

export function LandingFilm({ name, alt, playback }: Props) {
  const { motion, candidate, finished, finish } = playback;
  const [failed, setFailed] = useState(false);
  const [clip, setClip] = useState("");
  const [started, setStarted] = useState(false);
  const [ended, setEnded] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const retry = useRef<() => void>(() => {});
  const bus = name === "reveal" || name === "departure";
  // Version both posters and MP4s together so cached clips cannot outlive their posters.
  const path = "/media/ride/cycles-v1/" + name;
  const done = finished.includes(name) || !motion;
  // Keep the same decoded frame and compositor layer at natural end.
  // A separately encoded poster can change shadow levels, even at the same timestamp.
  const load =
    motion &&
    !!clip &&
    !failed &&
    (ended || (!done && (started || blocked || candidate === name)));
  const last = (done && !load) || blocked;
  const suffix = last ? ".webp" : "-start.webp";

  useEffect(() => {
    if (!motion) {
      setEnded(false);
      if (started) finish(name);
    }
  }, [motion, started, name, finish]);

  useEffect(() => {
    if (!load) return;
    // The two layouts have different crops. Never stretch or replay the old film.
    const changeLayout = () => {
      setEnded(false);
      finish(name);
    };
    narrow.addEventListener("change", changeLayout);
    return () => narrow.removeEventListener("change", changeLayout);
  }, [load, name, finish]);

  useEffect(() => {
    if (!load) return;
    const video = ref.current!;
    // Use a normal media URL. Some WebKit builds reject MP4 blob URLs.
    let cancelled = false;
    // A brief buffer refill can happen when another scene starts downloading.
    let timeout: number;
    const waiting = () => {
      clearTimeout(timeout);
      timeout = window.setTimeout(() => finish(name), 10000);
    };
    const playing = () => {
      clearTimeout(timeout);
      setBlocked(false);
      setStarted(true);
    };
    video.addEventListener("waiting", waiting);
    video.addEventListener("playing", playing);
    video.muted = true;
    video.src = clip;
    // Retry synchronously in the tap handler to preserve user activation.
    const play = () => {
      waiting();
      video.play().catch((error) => {
        if (cancelled) return;
        clearTimeout(timeout);
        if (error.name === "NotAllowedError") setBlocked(true);
        else finish(name);
      });
    };
    retry.current = play;
    play();
    return () => {
      clearTimeout(timeout);
      cancelled = true;
      video.removeEventListener("waiting", waiting);
      video.removeEventListener("playing", playing);
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [load, clip, finish, name]);

  if (failed) return null;
  return (
    <div className="ride-film" data-film={name} data-final={done || blocked}>
      <picture>
        <source
          media={narrow.media}
          srcSet={path + "-small" + suffix}
          width="800"
          height={bus ? 600 : 800}
        />
        <img
          src={path + suffix}
          alt={alt}
          width="1280"
          height="720"
          loading={name === "reveal" ? "eager" : "lazy"}
          fetchPriority={name === "reveal" ? "high" : "low"}
          onLoad={(e) => {
            const src = e.currentTarget.currentSrc;
            if (src.endsWith("-start.webp"))
              setClip(src.replace(/-start\.webp$/, ".mp4"));
          }}
          onError={() => {
            if (last) setFailed(true);
            else finish(name);
          }}
        />
      </picture>
      {load && (
        <video
          ref={ref}
          muted
          playsInline
          aria-hidden="true"
          disablePictureInPicture
          data-ready={started && !blocked}
          onEnded={() => {
            setEnded(true);
            finish(name);
          }}
          onError={() => {
            setEnded(false);
            finish(name);
          }}
        />
      )}
      {load && blocked && (
        <Button
          className="film-play"
          aria-label={`Воспроизвести видео. ${alt}`}
          onClick={() => retry.current()}
        >
          <Play size={18} aria-hidden />
          Воспроизвести
        </Button>
      )}
    </div>
  );
}
