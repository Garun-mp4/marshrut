import { useLayoutEffect, useRef, type ComponentType } from "react";
import {
  CalendarCheck,
  CalendarX,
  Clock3,
  LockKeyhole,
  Minus,
  Phone,
  Plus,
  Send,
} from "lucide-react";
import { phoneLabel, username, yearsLabel, validName } from "./profileTools";
import type { Data } from "./net";

export function Experience({
  years,
  on,
}: {
  years: number;
  on: (v: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const pitch = 24;
  useLayoutEffect(() => {
    ref.current!.scrollLeft = years * pitch;
  }, []);
  const select = (v: number) => {
    const n = Math.max(0, Math.min(80, v));
    ref.current!.scrollLeft = n * pitch;
    on(n);
  };
  return (
    <div className="experience">
      <div className="row">
        <span>Стаж за рулём</span>
        <strong>{yearsLabel(years)}</strong>
      </div>
      <div className="row">
        <button
          className="plain"
          aria-label="Уменьшить стаж"
          disabled={!years}
          onClick={() => select(years - 1)}
        >
          <Minus size={20} />
        </button>
        <div className="rail">
          <div
            className="ruler"
            role="slider"
            aria-label="Стаж за рулём"
            aria-valuetext={yearsLabel(years)}
            aria-valuemin={0}
            aria-valuemax={80}
            aria-valuenow={years}
            tabIndex={0}
            ref={ref}
            onScroll={(e) => {
              const n = Math.min(
                80,
                Math.max(0, Math.round(e.currentTarget.scrollLeft / pitch)),
              );
              if (n !== years) on(n);
            }}
            onKeyDown={(e) => {
              const actions: Record<string, number> = {
                Home: 0,
                End: 80,
                ArrowLeft: years - 1,
                ArrowRight: years + 1,
                ArrowDown: years - 1,
                ArrowUp: years + 1,
                PageDown: years - 5,
                PageUp: years + 5,
              };
              if (e.key in actions) {
                e.preventDefault();
                select(actions[e.key]);
              }
            }}
          >
            {Array.from({ length: 81 }, (_, i) => (
              <span
                key={i}
                style={{ flexBasis: pitch }}
                aria-hidden
                onClick={() => select(i)}
                className={i % 5 === 0 ? "major" : ""}
              >
                {i % 5 === 0 ? i : ""}
              </span>
            ))}
          </div>
        </div>
        <button
          className="plain"
          aria-label="Увеличить стаж"
          disabled={years === 80}
          onClick={() => select(years + 1)}
        >
          <Plus size={20} />
        </button>
      </div>
    </div>
  );
}
type InputProps = {
  p: Data;
  edit: (key: string) => (v: boolean | string) => void;
};
export function Switch({
  value,
  on,
  title,
  hint,
  icon: Icon,
}: {
  value: boolean;
  on: (v: boolean) => void;
  title: string;
  hint: string;
  icon: ComponentType<{ size: number }>;
}) {
  return (
    <label className="pref-switch">
      <span className="pref-icon">
        <Icon size={20} />
      </span>
      <span className="grow">
        {title}
        <small>{hint}</small>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={!!value}
        onChange={(e) => on(e.target.checked)}
        aria-label={title}
      />
    </label>
  );
}
export function Contacts({ p, edit, phone }: InputProps & { phone: string }) {
  const bad = p.telegram && !validName(p.telegram);
  return (
    <>
      <div className="prefs">
        <Switch
          title="Телефон"
          icon={Phone}
          hint={phoneLabel(phone || "") || "Добавьте в разделе «Безопасность»"}
          value={p.showPhone}
          on={edit("showPhone")}
        />
        <Switch
          title="Telegram"
          icon={Send}
          hint={
            p.showTelegram
              ? p.telegram && !bad
                ? "Ссылка видна пассажирам"
                : "Введите имя ниже"
              : "Ссылка скрыта"
          }
          value={p.showTelegram}
          on={edit("showTelegram")}
        />
        <label className="telegram-field">
          <span>Имя в Telegram</span>
          <span className="tg-box">
            <span>https://t.me/</span>
            <input
              aria-label="Имя в Telegram"
              autoCapitalize="none"
              spellCheck={false}
              autoCorrect="off"
              placeholder="username"
              value={p.telegram || ""}
              onChange={(e) => edit("telegram")(username(e.target.value))}
            />
          </span>
        </label>
        {bad ? (
          <small role="alert">
            Укажите от 5 до 32 латинских букв, цифр или знаков подчёркивания.
          </small>
        ) : p.showTelegram && !p.telegram ? (
          <small>Введите имя или вставьте ссылку, чтобы продолжить.</small>
        ) : (
          <small>Можно вставить ссылку или имя с @.</small>
        )}
      </div>
      <div className="pref-hint">
        <LockKeyhole size={17} />
        <small>
          {p.showPhone || p.showTelegram
            ? "Выбранные контакты увидит любой, кто откроет рейс, даже без входа."
            : "Ваши контакты скрыты. Включите только те, которые хотите показать всем посетителям рейса."}
        </small>
      </div>
    </>
  );
}
export function Notifications({ p, edit }: InputProps) {
  return (
    <>
      <div className="prefs">
        <Switch
          title="Новая бронь"
          hint="Когда пассажир забронирует место"
          icon={CalendarCheck}
          value={p.confirmed ?? true}
          on={edit("confirmed")}
        />
        <Switch
          title="Отмена брони"
          hint="Если пассажир отменит поездку"
          icon={CalendarX}
          value={p.cancel ?? true}
          on={edit("cancel")}
        />
        <Switch
          title="Скоро выезд"
          hint="За час до отправления"
          icon={Clock3}
          value={p.reminder ?? true}
          on={edit("reminder")}
        />
      </div>
      <small>
        {[p.confirmed, p.cancel, p.reminder].every((x) => x === false)
          ? "События скрыты. Включить их можно в профиле."
          : "События появятся в разделе «Рейсы». Лента обновляется каждые 30 секунд, пока кабинет открыт."}{" "}
        СМС и пуш-уведомления не отправляются.
      </small>
    </>
  );
}
