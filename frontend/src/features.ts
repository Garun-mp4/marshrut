import type { Data } from "./net";

export function pennies(raw: string | undefined) {
  if (!raw || !/^-?\d{1,10}([.,]\d{1,2})?$/.test(raw.trim())) return undefined;
  const [whole, part = ""] = raw.trim().replace("-", "").split(/[.,]/);
  return (
    (Number(whole) * 100 + Number(part.padEnd(2, "0"))) *
    (raw.trim().startsWith("-") ? -1 : 1)
  );
}
export const leftSeconds = (until: string, server: number, elapsed: number) =>
  Math.max(0, Math.ceil((Date.parse(until) - server - elapsed) / 1000));
export function dayGroups(items: Data[]) {
  return items.map(
    (n, i) =>
      !i ||
      new Date(n.at).toDateString() !==
        new Date(items[i - 1].at).toDateString(),
  );
}
export function queuedMoney(manifests: Data[]) {
  let count = 0,
    delta = 0;
  for (const m of manifests) {
    for (const op of m.pending || []) {
      count++;
      const fare = m.people?.find((p: Data) => p.id === op.seatId)?.fare;
      if (op.kind === "paid") delta += op.amount ?? fare ?? 0;
      if (op.kind === "undo" && op.field === "paid") delta -= fare ?? 0;
    }
  }
  return { count, delta };
}
