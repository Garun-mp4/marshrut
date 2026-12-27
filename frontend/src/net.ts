import type { components } from "./api";
import { openDB } from "idb";
export type Data = Record<string, any>;
export const device = (localStorage.device ||= crypto.randomUUID());
export async function api(
  path: string,
  body?: Data,
  key: string = crypto.randomUUID(),
) {
  const headers: Data = {
    "X-CSRFToken": document.cookie.match(/mr_csrf=([^;]+)/)?.[1] || "",
    "Content-Type": "application/json",
    "Idempotency-Key": key,
  };
  const r = await fetch("/api/v1/" + path, {
    method: body ? "POST" : "GET",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const result = await r
    .json()
    .catch(() => ({ error: "Сервер недоступен. Повторите позже" }));
  if (!r.ok || result.error)
    throw Object.assign(new Error(result.error), {
      status: r.status,
      code: result.code,
    });
  return result;
}
export const db = openDB("marshrut", 1, {
  upgrade(d) {
    d.createObjectStore("local");
  },
});
export async function cached(id: number) {
  const item = await (await db).get("local", "trip" + id);
  if (item && Date.now() - item.saved < 43200000) return item;
  if (item) await (await db).delete("local", "trip" + id);
}
async function contactKey() {
  const store = await db;
  let key = await store.get("local", "key");
  if (!key) {
    key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    await store.put("local", key, "key");
  }
  return key;
}
async function protect(action: Data) {
  if (action.kind !== "phone") return action;
  const { name, phone, ...rest } = action;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await contactKey(),
    new TextEncoder().encode(JSON.stringify({ name, phone })),
  );
  return { ...rest, sealed, iv };
}
async function restore(action: Data) {
  if (!action.sealed) return action;
  const { iv, sealed, ...rest } = action;
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    await contactKey(),
    sealed,
  );
  return { ...rest, ...JSON.parse(new TextDecoder().decode(plain)) };
}
export function projection(m: Data) {
  const copy = structuredClone(m);
  for (const d of copy.pending || []) {
    const person = copy.people.find((p: Data) => p.id === d.seatId);
    if (person) {
      if (d.kind === "undo") delete person[d.field];
      else person[d.kind] = true;
    }
    if (d.kind === "arrive") copy.state.phase = "arrived";
    if (d.kind === "close") copy.state.phase = "closed";
    if (d.kind === "depart" && copy.state.index < copy.stops.length - 1) {
      copy.state.phase = "road";
      copy.state.index++;
    }
  }
  return copy;
}
export async function queue(id: number, action: Data) {
  return navigator.locks.request("trip" + id, async () => {
    const m = await cached(id);
    if (!m) throw Error("Сначала загрузите рейс");
    const event = {
      ...(await protect(action)),
      device,
      trip: id,
      assignment: m.assignment,
      rev: m.rev,
      index: projection(m).state.index || 0,
      key: crypto.randomUUID(),
      seq: Number(localStorage.seq || 0) + 1,
      at: Date.now(),
    };
    localStorage.seq = event.seq;
    m.pending.push(event);
    await (await db).put("local", m, "trip" + id);
    return m;
  });
}
export async function sync(id: number) {
  return navigator.locks.request("trip" + id, async () => {
    const store = await db,
      key = "trip" + id,
      m = await cached(id);
    try {
      while (m?.pending.length) {
        const d = await restore(m.pending[0]);
        await api(
          d.kind === "phone" ? "trips/" + id + "/phone-orders" : "sync",
          d,
          d.key,
        );
        m.pending.shift();
        await store.put("local", m, key);
      }
      const snapshot: components["schemas"]["Manifest"] & Data = await api(
        "trips/" + id + "/manifest?device=" + device,
      );
      snapshot.pending = [];
      await store.put("local", snapshot, key);
      if (
        (snapshot.state as Data).handover >
        ((snapshot.state as Data).received || 0)
      )
        await api("ack", {
          trip: id,
          device,
          assignment: snapshot.assignment,
          rev: snapshot.rev,
        });
      for (const p of (snapshot.state as Data).waiting || []) {
        await api("manifest-receipts", {
          trip: id,
          device,
          assignment: snapshot.assignment,
          rev: snapshot.rev,
          order: p,
        });
      }
      return snapshot;
    } catch (e: any) {
      if (e.status === 403) await store.delete("local", key);
      throw e;
    }
  });
}
