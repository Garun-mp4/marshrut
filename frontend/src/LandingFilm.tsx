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
    !window.IntersectionObserver ||
    !navigator.onLine ||
    hardwareConcurrency <= 2 ||
    (deviceMemory !== undefined && deviceMemory <= 2) ||
    connection?.saveData ||
    (connection?.effectiveType && connection.effectiveType !== "4g") ||
    (connection?.downlink !== undefined && connection.downlink < 3) ||
    (connection?.rtt !== undefined && connection.rtt >= 350)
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
  const stop = useCallback(() => setMotion(false), []);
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
      setCandidate(undefined);
      still.removeEventListener("change", check);
      connection?.removeEventListener?.("change", check);
      document.removeEventListener("visibilitychange", select);
      window.removeEventListener("offline", stop);
    };
  }, [root, motion, menuOpen, stop, finished]);
  return {
    candidate: motion && !menuOpen ? candidate : undefined,
    motion,
    stop,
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
  const { motion, candidate, finished, finish, stop } = playback;
  const [failed, setFailed] = useState(false);
  const [clip, setClip] = useState("");
  const [started, setStarted] = useState(false);
  const [ended, setEnded] = useState(false);
  const [finalReady, setFinalReady] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const baseline = useRef<VideoPlaybackQuality | undefined>(undefined);
  const bus = name === "reveal" || name === "departure";
  const path = "/media/ride/" + name;
  const done = finished.includes(name) || !motion;
  const load = (started || candidate === name) && !!clip && !done && !failed;
  // Swap in a still exported from the last frame underneath the playing video.
  // Release the decoder only after that image has loaded.
  const last = done || started;
  const suffix = last ? ".webp" : "-start.webp";
  useEffect(() => {
    if (ended && finalReady) finish(name);
  }, [ended, finalReady, name, finish]);

  useEffect(() => {
    if (!load) return;
    const video = ref.current!;
    // Use a normal media URL. Some WebKit builds reject MP4 blob URLs.
    let cancelled = false;
    // A brief buffer refill can happen when another scene starts downloading.
    let timeout: number;
    const waiting = () => {
      clearTimeout(timeout);
      timeout = window.setTimeout(() => finish(name), 3500);
    };
    const playing = () => {
      clearTimeout(timeout);
      setStarted(true);
    };
    video.addEventListener("waiting", waiting);
    video.addEventListener("playing", playing);
    waiting();
    video.muted = true;
    video.src = clip;
    video.play().catch((error) => {
      if (cancelled) return;
      if (error.name === "NotAllowedError") stop();
      else finish(name);
    });
    return () => {
      clearTimeout(timeout);
      cancelled = true;
      video.removeEventListener("waiting", waiting);
      video.removeEventListener("playing", playing);
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [load, clip, stop, finish, name]);

  // Frame counts are cumulative. Ignore frames skipped while offscreen.
  useEffect(() => {
    if (candidate === name)
      baseline.current = ref.current?.getVideoPlaybackQuality?.();
  }, [candidate, name, load]);

  if (failed) return null;
  return (
    <div className="ride-film" data-film={name} data-final={done}>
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
            else setFinalReady(true);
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
          data-ready={started}
          onEnded={() => setEnded(true)}
          onError={() => finish(name)}
          onTimeUpdate={({ currentTarget }) => {
            if (candidate !== name || document.hidden) return;
            const quality = currentTarget.getVideoPlaybackQuality?.();
            if (!quality) return;
            const frames =
              quality.totalVideoFrames -
              (baseline.current?.totalVideoFrames ?? 0);
            const dropped =
              quality.droppedVideoFrames -
              (baseline.current?.droppedVideoFrames ?? 0);
            if (frames >= 45 && dropped > frames * 0.1) stop();
          }}
        />
      )}
    </div>
  );
}
