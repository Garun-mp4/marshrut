import { useRef, useLayoutEffect, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ChevronLeft, Menu, X } from "lucide-react";
import blackLogo from "../assets/logo-black-no-bg.svg";
import whiteLogo from "../assets/logo-white-no-bg.svg";
export function Brand({ onBlack = false }: { onBlack?: boolean }) {
  return (
    <Link className="brand" to="/" aria-label="MARSHRUT">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcSet={whiteLogo} />
        <img
          src={onBlack ? whiteLogo : blackLogo}
          width="42"
          height="20"
          alt=""
        />
      </picture>
      <span>MARSHRUT</span>
    </Link>
  );
}
export function ProfileAvatar({
  name,
  photo,
}: {
  name: string;
  photo?: string;
}) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toUpperCase();
  return (
    <span className="profile-avatar" aria-hidden="true">
      {initials}
      {photo && (
        <img
          key={photo}
          alt=""
          src={"data:image/jpeg;base64," + photo}
          onError={(event) => {
            event.currentTarget.hidden = true;
          }}
        />
      )}
    </span>
  );
}

export function ProfileLink({
  name,
  photo,
  driver = false,
}: {
  name?: string;
  photo?: string;
  driver?: boolean;
}) {
  const label = driver ? "Настройки водителя" : "Профиль";
  const displayName = name?.trim() || "Профиль";
  const to = driver ? "/app/driver/cab/profile" : "/app/profile";
  const { pathname } = useLocation();
  return (
    <Link
      className="account profile-link"
      to={to}
      aria-label={name?.trim() ? label + ", " + displayName : label}
      aria-current={pathname === to ? "page" : undefined}
    >
      <span className="profile-pill">
        <ProfileAvatar name={displayName} photo={photo} />
        <span className="profile-link-name">{displayName}</span>
      </span>
    </Link>
  );
}

export function SiteHeader({
  children,
  autoHide = false,
}: {
  children: ReactNode;
  autoHide?: boolean;
}) {
  const bar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!autoHide) return;
    const header = bar.current!;
    const root = document.documentElement;
    // Ignore elastic overscroll at either edge, especially on iOS.
    const position = () =>
      Math.max(
        0,
        Math.min(window.scrollY, root.scrollHeight - root.clientHeight),
      );
    let previous = position();
    let start = previous;
    const scroll = () => {
      const y = position();
      if (y === previous) return;
      if (y < previous) {
        start = y;
        header.removeAttribute("data-hidden");
      } else if (y - start >= 10 && y >= header.offsetHeight) {
        // A little downward travel avoids flicker after reversing direction.
        header.toggleAttribute("data-hidden", true);
      }
      previous = y;
    };
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", scroll);
      header.removeAttribute("data-hidden");
    };
  }, [autoHide]);
  return (
    <header ref={bar} className="appbar" data-autohide={autoHide || undefined}>
      <div className="row wrap">
        <Brand onBlack />
        {children}
      </div>
    </header>
  );
}

export function Navigation({
  links,
  account,
}: {
  links: string[][];
  account?: ReactNode;
}) {
  const location = useLocation(),
    navigate = useNavigate();
  const open = location.state?.navigation === true;
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const button = trigger.current!,
      menu = panel.current!;
    const header = button.closest(".appbar")!;
    const background = Array.from(header.parentElement!.children).filter(
      (el): el is HTMLElement =>
        el !== header && el instanceof HTMLElement && !el.inert,
    );
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    background.forEach((el) => (el.inert = true));
    const desktop = matchMedia("(min-width:821px)");
    const close = () => navigate(-1);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
      if (e.key !== "Tab") return;
      const controls = [...menu.querySelectorAll("a"), button];
      const i = controls.indexOf(document.activeElement as HTMLAnchorElement);
      e.preventDefault();
      controls[
        (i + (e.shiftKey ? -1 : 1) + controls.length) % controls.length
      ].focus();
    };
    menu.querySelector("a")?.focus({ preventScroll: true });
    window.addEventListener("keydown", key);
    desktop.addEventListener("change", close);
    if (desktop.matches) close();
    return () => {
      window.removeEventListener("keydown", key);
      desktop.removeEventListener("change", close);
      document.body.style.overflow = previous;
      background.forEach((el) => (el.inert = false));
      if (button.isConnected) button.focus({ preventScroll: true });
    };
  }, [open, navigate]);
  const active = links
    .filter(
      ([, url]) =>
        (location.pathname === url.split("?")[0] ||
          (url !== "/app" && location.pathname.startsWith(url + "/"))) &&
        (!url.includes("?") || url.split("?")[1] === location.search.slice(1)),
    )
    .at(-1);
  return (
    <>
      {open && (
        <div
          className="menu-dismiss"
          onClick={() => navigate(-1)}
          aria-hidden="true"
        />
      )}
      <nav
        ref={panel}
        id="primary-links"
        aria-label="Основные разделы"
        className={open ? "open" : ""}
      >
        {links.map(([name, url]) => (
          <Link
            key={name + url}
            replace={open}
            aria-current={active?.[1] === url ? "page" : undefined}
            to={url}
          >
            {name}
          </Link>
        ))}
      </nav>
      {account}
      <button
        type="button"
        ref={trigger}
        className="burger plain"
        aria-label="Меню"
        aria-expanded={open}
        aria-controls="primary-links"
        onClick={() =>
          open
            ? navigate(-1)
            : navigate(location, {
                state: { ...location.state, navigation: true },
              })
        }
      >
        {open ? <X /> : <Menu />}
      </button>
    </>
  );
}
export function Title({
  children,
  back,
  small,
}: {
  children: ReactNode;
  back?: string | (() => void);
  small?: string;
}) {
  const nav = useNavigate();
  return (
    <div className="heading">
      {back && (
        <button
          className="plain"
          onClick={() => (typeof back === "string" ? nav(back) : back())}
        >
          <ChevronLeft size={17} /> Назад
        </button>
      )}{" "}
      {small && <small>{small}</small>}
      <h1>{children}</h1>
    </div>
  );
}
