import { describe, it, expect, vi } from "vitest";
vi.mock("idb", () => ({ openDB: () => Promise.resolve(null) }));
vi.stubGlobal("localStorage", {});
const { projection } = await import("./net");
const { adjacent } = await import("./Passenger");
describe("Схема салона", () => {
  it("пропускает занятые кресла и проход", () => {
    const trip = {
      bus: {
        rows: [
          [1, 2, -1, 3],
          [4, 5, -1, 6],
          [7, 8, 9, 10],
        ],
      },
      taken: { 1: "taken", 4: "hold", 7: "offline" },
    };
    expect(adjacent(trip, 2)).toEqual([8, 9]);
    expect(adjacent(trip, 4)).toEqual([]);
  });
});
describe("Автономная ведомость", () => {
  it("накладывает события на копию по порядку", () => {
    const m = {
      pending: [
        { kind: "arrive" },
        { kind: "board", seatId: 8 },
        { kind: "paid", seatId: 8 },
        { kind: "undo", field: "paid", seatId: 8 },
      ],
      state: { phase: "ready" },
      people: [{ id: 8 }],
    };
    expect(projection(m).people).toEqual([{ id: 8, board: true }]);
    expect(projection(m).state.phase).toBe("arrived");
    expect(m.people).toEqual([{ id: 8 }]);
  });
});
