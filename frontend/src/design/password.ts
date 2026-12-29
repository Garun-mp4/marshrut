import banned from "../../../backend/core/weak.json";

export function rules(value: string) {
  const n = Array.from(value).length;
  const word = value.trim().toLowerCase();
  const stem = word.replace(/^[^a-zа-яё]+|[^a-zа-яё]+$/gu, "");
  const plain = word.replace(/^[^a-zа-яё0-9]+|[^a-zа-яё0-9]+$/gu, "");
  const predictable =
    banned.includes(stem) ||
    banned.includes(plain) ||
    /^(.{1,8})\1{1,}$/su.test(word) ||
    /^(.)\1{4,}$/u.test(stem);
  const checks = [
    [n >= 8 && n <= 256, "8–256 символов"],
    [/\p{Lu}/u.test(value), "Заглавная буква"],
    [/\p{Nd}/u.test(value), "Цифра"],
    [/[\p{P}\p{S}]/u.test(value), "Знак (-, _, $)"],
  ] as const;
  return {
    n,
    checks,
    predictable,
    valid: checks.every(([ok]) => ok) && !predictable,
  };
}

function meetsStrongRules(value: string) {
  const result = rules(value);
  return (
    result.valid &&
    result.n >= 15 &&
    !/(.{1,8})\1{2,}/su.test(value.toLowerCase())
  );
}

export async function strong(value: string) {
  if (!meetsStrongRules(value)) return false;
  const { score } = await import("./strength");
  return score(value) === 4;
}

// Only the meter needs the lazy dictionary. Generation must work offline.
export function generate() {
  const symbols =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_$!@#%&?";
  const limit = 256 - (256 % symbols.length);
  for (let attempt = 0; attempt < 64; attempt++) {
    let value = "";
    for (const b of crypto.getRandomValues(new Uint8Array(48))) {
      if (b < limit) value += symbols[b % symbols.length];
      if (value.length === 20) break;
    }
    if (value.length === 20 && meetsStrongRules(value)) return value;
  }
  throw Error("Не удалось создать пароль");
}
