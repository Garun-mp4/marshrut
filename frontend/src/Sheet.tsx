import { useRef, useLayoutEffect, useId, type ReactNode } from "react";
import { X } from "lucide-react";
export function Sheet({
  title,
  close,
  children,
  footer,
  animate = false,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  footer?: ReactNode;
  animate?: boolean;
  busy?: boolean;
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
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={animate ? "trip-sheet sheet-animated" : "trip-sheet"}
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
