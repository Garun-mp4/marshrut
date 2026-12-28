import { readFileSync } from "node:fs";
import { join } from "node:path";

export function staffPin(role) {
  return role === 5
    ? readFileSync(
        join(process.env.MR_LOCAL || "../.local", "admin-pin.txt"),
        "ascii",
      ).trim()
    : "2718";
}
