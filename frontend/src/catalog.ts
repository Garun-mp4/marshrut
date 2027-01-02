// Starting layouts, not manufacturer specifications. Counts exclude the driver.
export const makes: Record<string, Record<string, number>> = {
  Volkswagen: {
    "Crafter средняя база": 13,
    "Crafter длинная база": 16,
    "Crafter удлинённый": 19,
    "Transporter Shuttle": 8,
    "Transporter Kombi": 5,
    Caravelle: 8,
    Multivan: 6,
    "Caddy Maxi": 6,
    "ID. Buzz": 4,
    "ID. Buzz Long": 6,
  },
  "Mercedes-Benz": {
    "Sprinter компактный": 13,
    "Sprinter длинный": 16,
    "Sprinter удлинённый": 19,
    "Vito Tourer": 8,
    "V-Класс": 7,
  },
  ГАЗ: { "Газель NEXT": 16, "Газель Бизнес": 13, Соболь: 7 },
  Ford: { Transit: 16, "Transit Custom": 8 },
  Другие: {
    "Peugeot Boxer": 16,
    "Fiat Ducato": 16,
    "Iveco Daily": 19,
    "Hyundai H-1": 8,
    "Своя модель": 7,
  },
};
export const templates: Record<string, number[]> = {
  "1 + 1": [1, -1, 1],
  "2 + 1": [1, 1, -1, 1],
  "1 + 2": [1, -1, 1, 1],
  "2 + 2": [1, 1, -1, 1, 1],
  "Сзади 3": [1, 1, 1],
  "Сзади 4": [1, 1, 1, 1],
  "Сзади 5": [1, 1, 1, 1, 1],
};
// Existing seats retain their identity until reconcile renumbers the cabin.
export const NEW_SEAT = 1000;
export function templateRow(pattern: number[], current: number[] = []) {
  return pattern.map((cell, j) => {
    if (cell <= 0) return cell;
    return current.length === pattern.length && current[j] > 0
      ? current[j]
      : NEW_SEAT;
  });
}
export function numbered(rows: number[][]) {
  let n = 0;
  return rows.map((row) => row.map((x) => (x > 0 ? ++n : x)));
}
export function layout(count: number) {
  const rows: number[][] = [];
  if (count === 4)
    return [
      [1, 2],
      [3, 4],
    ];
  const compact = count <= 8;
  while (count > 4) {
    const pair = compact;
    rows.push(templates[pair ? "1 + 1" : "2 + 1"]);
    count -= pair ? 2 : 3;
  }
  return numbered([...rows, Array(count).fill(1)]);
}
export function reconcile(rows: number[][], quota: number[]) {
  const next = numbered(rows);
  return {
    rows: next,
    count: next.flat().filter((x) => x > 0).length,
    quota: next.flatMap((row, i) =>
      row.filter(
        (x, j) =>
          x > 0 && (rows[i][j] === NEW_SEAT || quota.includes(rows[i][j])),
      ),
    ),
  };
}
