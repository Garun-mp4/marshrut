import { it, expect } from "vitest";
import { makes, layout, reconcile, templateRow, templates } from "./catalog";
it("keeps reservations only on matching seats and starts copies online", () => {
  const row = [1, 2, -1, 3];
  const replaced = templateRow(templates["1 + 2"], row);
  expect(reconcile([replaced, templateRow(row)], [2])).toEqual({
    rows: [
      [1, -1, 2, 3],
      [4, 5, -1, 6],
    ],
    count: 6,
    quota: [2, 4, 5, 6],
  });
  expect(templateRow(templates["2 + 2"], row)).toEqual([
    1000, 1000, -1, 1000, 1000,
  ]);
});
it("builds sequential layouts for the whole catalog", () => {
  for (const variants of Object.values(makes))
    for (const count of Object.values(variants)) {
      const rows = layout(count);
      expect(rows.flat().filter((x) => x > 0)).toEqual(
        Array.from({ length: count }, (_, i) => i + 1),
      );
      expect(rows.at(-1)?.every((x) => x > 0)).toBe(true);
    }
});
it("keeps reserved seats through row changes", () => {
  expect(
    reconcile(
      [
        [3, 4],
        [-2, 2, 1000],
      ],
      [1, 2, 3],
    ),
  ).toEqual({
    rows: [
      [1, 2],
      [-2, 3, 4],
    ],
    count: 4,
    quota: [1, 3, 4],
  });
});
