import type { Data } from "./net";

export const travellerDefaults = { type: "Паспорт", country: "Россия" };

export function initialisePeople(
  chosen: Data[],
  previous: Data[],
  profile?: Data,
) {
  const hasSelf = previous.some(
    (p) => p.self && chosen.some((s) => s.seat === p.seat),
  );
  return chosen.map(({ seat }, i) => {
    const saved = previous.find((p) => p.seat === seat);
    if (saved) return saved;
    const self = !hasSelf && i === 0;
    return { ...travellerDefaults, ...(self ? profile : {}), self, seat };
  });
}

export function displayBirth(value = "") {
  return value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3.$2.$1");
}

// Keep incomplete dates editable. Only a complete ISO date can pass validation.
export function parseBirth(value: string) {
  const digits = displayBirth(value).replace(/\D/g, "").slice(0, 8);
  const day = digits.slice(0, 2),
    month = digits.slice(2, 4),
    year = digits.slice(4);
  return digits.length === 8
    ? [year, month, day].join("-")
    : [day, month, year].filter(Boolean).join(".");
}

export function travellerErrors(p: Data, today: string) {
  const errors: Record<string, string> = {};
  if (p.token) return errors;
  if (!/\S+\s+\S+/.test(p.name || "")) errors.name = "Укажите фамилию и имя";
  const date = new Date(p.birth);
  if (
    !p.birth ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== p.birth
  )
    errors.birth = "Укажите дату в формате ДД.ММ.ГГГГ";
  else if (p.birth < "1900-01-01" || p.birth > today)
    errors.birth = "Укажите дату с 1900 года по сегодня";
  if (!p.gender) errors.gender = "Выберите пол";
  if (!p.country?.trim()) errors.country = "Укажите гражданство";
  if (!p.type) errors.type = "Выберите документ";
  if (!p.number?.trim()) errors.number = "Введите номер документа";
  if (!p.self && !p.consent)
    errors.consent = "Подтвердите право оформить билет";
  return errors;
}
