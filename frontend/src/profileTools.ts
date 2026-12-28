export function plural(n: number, forms: string[]) {
  return forms[
    n % 100 >= 11 && n % 100 <= 14
      ? 2
      : n % 10 === 1
        ? 0
        : n % 10 >= 2 && n % 10 <= 4
          ? 1
          : 2
  ];
}
export const yearsLabel = (n: number) =>
  n ? n + " " + plural(n, ["год", "года", "лет"]) : "Меньше года";
export function username(text: string) {
  return text
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?t\.me\//i, "")
    .replace(/^@/, "")
    .split(/[?#]/)[0]
    .replace(/\/$/, "");
}
export const validName = (s: string) => /^[a-zA-Z0-9_]{5,32}$/.test(s);
export const phoneLabel = (s: string) =>
  s.replace(/^7(\d{3})(\d{3})(\d{2})(\d{2})$/, "+7 $1 $2-$3-$4");
export const criteria = [
  "Соблюдение брони",
  "Чистота",
  "Комфорт",
  "Пунктуальность",
  "Вежливость",
  "Вождение",
];
