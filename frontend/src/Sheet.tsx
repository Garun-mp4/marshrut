import { useRef, useLayoutEffect, useId, type ReactNode } from "react";
import { X } from "lucide-react";

// Keep the trigger visible. On narrow screens the longer side gets a
// scrollable sheet, including after a change of orientation or text size.
function placeSheet(el: HTMLDialogElement, anchor: HTMLElement) {
  const box = anchor.getBoundingClientRect();
  const area =
    anchor.closest("[data-sheet-area]")?.getBoundingClientRect() ?? box;
  const gap = 12,
    width = el.offsetWidth,
    edge = document.documentElement.clientWidth - gap;
  const middle = box.top + box.height / 2;
  const line =
    anchor.closest("[data-sheet-line]")?.getBoundingClientRect() ?? box;
  const above = line.top - gap * 2;
  const below = innerHeight - line.bottom - gap * 2;
  const side = area.right + gap + width <= edge;
  const up = !side && above > below;
  const room = side ? innerHeight - 2 * gap : Math.max(above, below);
  el.style.setProperty("--sheet-room", Math.max(140, room) + "px");
  const height = el.offsetHeight;
  const left = side
    ? area.right + gap
    : Math.max(
        gap,
        Math.min(edge - width, area.left + (area.width - width) / 2),
      );
  const top = side
    ? middle - height / 2
    : up
      ? line.top - height - gap
      : line.bottom + gap;
  el.style.left = left + "px";
  el.style.top =
    Math.max(gap, Math.min(top, innerHeight - height - gap)) + "px";
  el.dataset.side = side ? "right" : up ? "above" : "below";
  const pointer = side
    ? middle - el.offsetTop
    : box.left + box.width / 2 - left;
  el.style.setProperty(
    "--pointer",
    Math.max(22, Math.min(pointer, (side ? height : width) - 22)) + "px",
  );
}
export function Sheet({
  title,
  close,
  children,
  footer,
  animate = false,
  busy = false,
  anchor,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  footer?: ReactNode;
  animate?: boolean;
  busy?: boolean;
  anchor?: HTMLElement;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const labelId = useId();
  const outside = useRef(false);
  const dismiss = () => {
    const el = ref.current;
    if (!el || busy || el.inert) return;
    if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      close();
      return;
    }
    el.inert = true;
    el.classList.add("sheet-leaving");
    const finish = () => {
      if (el.open) close();
    };
    Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(finish);
  };
  useLayoutEffect(() => {
    const el = ref.current!;
    anchor?.focus({ preventScroll: true });
    el.showModal();
    return () => el.close();
  }, [anchor]);
  useLayoutEffect(() => {
    if (!anchor) return;
    const el = ref.current!;
    const place = () => placeSheet(el, anchor);
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    observer.observe(anchor);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [anchor]);
  return (
    <dialog
      ref={ref}
      className={
        "trip-sheet" +
        (animate ? " sheet-animated" : "") +
        (anchor ? " sheet-anchored" : "")
      }
      aria-labelledby={labelId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onPointerDown={(e) => {
        outside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (outside.current && e.target === e.currentTarget) dismiss();
      }}
    >
      <div className="sheet-layout">
        <header className="row">
          <h2 id={labelId}>{title}</h2>
          <button
            className="sheet-close"
            aria-label="Закрыть"
            disabled={busy}
            onClick={dismiss}
          >
            <X size={21} />
          </button>
        </header>
        <div className="sheet-content stack">{children}</div>
        {footer && <footer className="row">{footer}</footer>}
      </div>
    </dialog>
  );
}
