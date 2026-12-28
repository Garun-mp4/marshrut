import { useRef, useLayoutEffect, useId, type ReactNode } from "react";
import { X } from "lucide-react";
export function Sheet({
  title,
  close,
  children,
  footer,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const labelId = useId();
  const outside = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="trip-sheet"
      aria-labelledby={labelId}
      onCancel={close}
      onPointerDown={(e) => {
        outside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (outside.current && e.target === e.currentTarget) close();
      }}
    >
      <div className="sheet-layout">
        <header className="row">
          <h2 id={labelId}>{title}</h2>
          <button className="sheet-close" aria-label="Закрыть" onClick={close}>
            <X size={21} />
          </button>
        </header>
        <div className="sheet-content stack">{children}</div>
        {footer && <footer className="row">{footer}</footer>}
      </div>
    </dialog>
  );
}
