import type { Data } from "./net";

export type View = "stop" | "aboard" | "due" | "all";

export function manifestRows(m: Data) {
  const i = m.state.index ?? 0;
  const all = (m.people as Data[])
    .filter((p) => p.status !== "hold" && !p.absent)
    .sort((p, q) => p.seat - q.seat || p.a - q.a);
  const passengers = all.filter((p) => p.status === "confirmed");
  const aboard = passengers.filter((p) => p.board && !p.exit);
  const due = passengers.filter(
    (p) => p.board && !p.paid && !p.online && !p.returning,
  );
  const exit = passengers.filter((p) => p.b === i && p.board);
  const enter = all.filter((p) => p.a === i && p.status !== "block");
  // Match the departure checks, including a passenger with a dispute
  // and luggage still due after the passenger has stepped off.
  const remaining = passengers.filter(
    (p) =>
      !p.dispute &&
      ((p.a === i && !p.board) ||
        (p.b === i && (!p.exit || (p.units && !p.bag)))),
  );
  const stop = [...exit, ...enter];
  return {
    all,
    stop,
    aboard,
    due,
    remaining,
    enter,
    exit,
    amount: due.reduce((sum, p) => sum + p.fare, 0),
    occupied: new Set(exit.filter((p) => !p.exit).map((p) => p.seat)),
  };
}

export function findPeople(people: Data[], value: string) {
  const query = value.trim().replace(/^№\s*/, "").toUpperCase();
  if (!query) return people;
  const numeric = /^\d{1,2}$/.test(query);
  return people.filter((p) =>
    numeric
      ? p.seat === Number(query)
      : [p.code, typeof p.ticket === "string" && p.ticket].some(
          (code) => code && code.toUpperCase().includes(query),
        ),
  );
}
