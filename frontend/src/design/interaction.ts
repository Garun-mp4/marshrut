// Track the current input, not the device: a phone/tablet can also use a mouse.
export function bindInteractions(doc: Document) {
  const win = doc.defaultView!;
  const root = doc.documentElement;
  const controller = new AbortController();
  const options = { capture: true, passive: true, signal: controller.signal };
  let pressed: Element | null = null;
  let source: number | string | undefined;
  let since = 0;
  let timer: number | undefined;

  function clear() {
    win.clearTimeout(timer);
    pressed?.removeAttribute("data-pressed");
    pressed = null;
    source = undefined;
  }
  function input(e: PointerEvent) {
    if (e.isPrimary)
      root.toggleAttribute("data-mouse", e.pointerType === "mouse");
  }
  function press(target: EventTarget | null, id: number | string) {
    clear();
    if (!(target instanceof win.Element)) return;
    const control = target.closest("button:enabled, a[href], summary");
    if (!control || (id === " " && control.matches("a"))) return;
    pressed = control;
    source = id;
    since = performance.now();
    pressed.setAttribute("data-pressed", "");
  }
  function release(id: number | string) {
    if (source !== id) return;
    // Let even a quick tap paint. Never delay the click or capture the pointer.
    const remaining = 100 - (performance.now() - since);
    if (remaining > 0) timer = win.setTimeout(clear, remaining);
    else clear();
  }

  root.toggleAttribute("data-mouse", win.matchMedia("(hover: hover)").matches);
  doc.addEventListener("pointerover", input, options);
  doc.addEventListener(
    "pointerdown",
    (e) => {
      input(e);
      if (e.isPrimary && e.button === 0) press(e.target, e.pointerId);
      else clear();
    },
    options,
  );
  doc.addEventListener("pointerup", (e) => release(e.pointerId), options);
  doc.addEventListener("pointercancel", clear, options);
  doc.addEventListener(
    "pointerleave",
    (e) => {
      if (e.target === root && e.pointerType === "mouse" && e.buttons) clear();
    },
    options,
  );
  doc.addEventListener(
    "keydown",
    (e) => {
      if (!e.repeat && (e.key === " " || e.key === "Enter"))
        press(e.target, e.key);
    },
    options,
  );
  doc.addEventListener("keyup", (e) => release(e.key), options);
  doc.addEventListener(
    "focusout",
    () => {
      if (typeof source === "string") clear();
    },
    options,
  );
  doc.addEventListener("visibilitychange", clear, options);
  win.addEventListener("blur", clear, options);
  win.addEventListener("pagehide", clear, options);
  return () => {
    clear();
    controller.abort();
    root.removeAttribute("data-mouse");
  };
}
