import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  MapPin,
  type LucideIcon,
} from "lucide-react";
import "./entry.css";

export function Entry({
  title,
  subtitle,
  icon: Icon,
  back = "/app",
  backTitle = "К поиску",
  children,
}: {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  back?: string;
  backTitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="entry">
      <Link className="entry-back" to={back}>
        <ChevronLeft size={18} />
        {backTitle}
      </Link>
      <div className="entry-grid">
        <header className="entry-hero">
          <div className="entry-emblem">
            <Icon size={32} strokeWidth={1.8} aria-hidden />
          </div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
          <svg
            className="entry-map"
            viewBox="0 0 400 170"
            fill="none"
            aria-hidden="true"
          >
            <g stroke="white" strokeWidth="7" strokeLinejoin="round">
              <path d="M-5 80H113L190 3M5 185L113 80V-10M-20 142H168L219 91H420M253 196L345 104V-8M170 200V91L235 26H416M-10 24H30L93 87M250 6V180M-10 112H96L162 178M374 177L292 95V-8" />
            </g>
            <path
              d="M-10 137H63Q76 137 87 126L127 86Q137 76 150 76H214Q227 76 237 66L260 43Q270 33 283 33H338"
              stroke="#086dda"
              strokeWidth="6"
              strokeLinecap="round"
            />
            <g stroke="#086dda" strokeWidth="5" fill="#fff">
              <circle cx="56" cy="137" r="7" />
              <circle cx="174" cy="76" r="7" />
              <circle cx="329" cy="33" r="7" />
            </g>
            <circle cx="329" cy="33" r="22" fill="#0071e3" opacity=".14" />
          </svg>
        </header>
        <div className="entry-content">{children}</div>
      </div>
    </div>
  );
}

export function Choice({
  icon: Icon,
  title,
  hint,
  to,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  to: string;
}) {
  return (
    <Link className="entry-choice" to={to}>
      <span className="entry-symbol">
        <Icon size={21} aria-hidden />
      </span>
      <span>
        <b>{title}</b>
        <small>{hint}</small>
      </span>
      <ChevronRight size={19} aria-hidden />
    </Link>
  );
}
export function Empty({
  icon: Icon = MapPin,
  title,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <section className="route-empty">
      <span className="entry-symbol">
        <Icon size={26} aria-hidden />
      </span>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
