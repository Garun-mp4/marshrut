import { useLayoutEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BusFront, UserRound, Building2, type LucideIcon } from "lucide-react";
import type { Data } from "./net";
import "./modes.css";

type Mode = { url: string; label: string; icon: LucideIcon };
const passenger = { url: "/app", label: "Пассажир", icon: UserRound };
const driver = { url: "/app/driver", label: "Панель водителя", icon: BusFront };
export function modesFor(user: Data) {
  const modes: Mode[] = [passenger];
  const roles: Data[] = user.roles || [];
  if (roles.some((r) => r.role === "driver")) modes.push(driver);
  const companies = new Map<number, Data>();
  for (const r of roles) {
    if (
      r.role === "owner" ||
      (r.role === "dispatch" && !companies.has(r.carrier_id))
    )
      companies.set(r.carrier_id, r);
  }
  for (const r of companies.values()) {
    const label = r.role === "owner" ? "Управление" : "Диспетчерская";
    modes.push({
      url: "/app/company/" + r.carrier_id,
      label: companies.size > 1 ? label + " · " + r.carrier__name : label,
      icon: Building2,
    });
  }
  return modes;
}
export function modeFor(path: string, user: Data) {
  if (path === "/app/admin" && user.admin) return path;
  if (path.startsWith("/app/driver/") || path === "/app/shifts")
    path = driver.url;
  return modesFor(user).find((m) => m.url === path)?.url || passenger.url;
}

// Only resume on a fresh launch. Deep links, browser history and explicit
// passenger navigation always win. Admin requires a deliberate visit.
export function ModeMemory({ user }: { user: Data }) {
  const loc = useLocation();
  const navigate = useNavigate();
  const first = useRef(true);
  const active = modeFor(loc.pathname, user);
  useLayoutEffect(() => {
    const key = "mrMode:" + user.id;
    const launch =
      first.current &&
      loc.key === "default" &&
      loc.pathname === "/app" &&
      !loc.search &&
      !loc.hash;
    first.current = false;
    if (active === "/app/admin") return;
    try {
      const last = localStorage.getItem(key);
      if (
        launch &&
        last &&
        last !== active &&
        modesFor(user).some((m) => m.url === last)
      ) {
        navigate(last, { replace: true });
        return;
      }
      localStorage.setItem(key, active);
    } catch {
      /* navigation also works with restricted storage */
    }
  }, [user, loc, active, navigate]);
  return null;
}

export function ModeBar({
  modes = [passenger, driver],
  active = driver.url,
  preview = false,
}: {
  modes?: Mode[];
  active?: string;
  preview?: boolean;
}) {
  const navigate = useNavigate();
  const compact = modes.length > 2;
  return (
    <div className={"mode-bar" + (compact ? " mode-many" : "")}>
      <div
        className="mode-options"
        role={preview ? undefined : "navigation"}
        aria-label={preview ? undefined : "Режим приложения"}
      >
        {modes.map(({ url, label, icon: Icon }) => {
          const content = (
            <>
              <Icon size={17} />
              {label}
            </>
          );
          return preview ? (
            <span key={url} className={url === active ? "is-current" : ""}>
              {content}
            </span>
          ) : (
            <Link
              key={url}
              aria-current={url === active ? "page" : undefined}
              to={url}
            >
              {content}
            </Link>
          );
        })}
      </div>
      {compact && (
        <select
          disabled={preview}
          aria-label="Режим приложения"
          value={active}
          onChange={(e) => navigate(e.target.value)}
        >
          {modes.map((m) => (
            <option key={m.url} value={m.url}>
              {m.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
