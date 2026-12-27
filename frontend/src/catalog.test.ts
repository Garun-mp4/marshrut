import { it, expect } from "vitest";
import { makes, layout, reconcile } from "./catalog";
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
