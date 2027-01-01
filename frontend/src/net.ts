import type { components } from "./api";
import { openDB } from "idb";
export type Data = Record<string, any>;
// randomUUID is available only on secure origins. A phone may connect
// to the demo over a plain HTTP LAN address.
export function requestId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(
    bytes,
    (v, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0"),
  ).join("");
}
export const device = (localStorage.device ||= requestId());
// Bind writes to the account last verified in this tab. The shared storage
// value can already belong to a different tab before its event is delivered.
let tabAccount = localStorage.mrAccount;
export async function api(
  path: string,
  body?: Data,
  key: string = requestId(),
  signal?: AbortSignal,
) {
  const owner = localStorage.mrAccount;
  const headers: Data = {
    ...(body &&
    tabAccount &&
    ![
      "auth/login",
      "auth/confirm",
      "auth/register",
      "auth/forgot",
      "auth/resend",
    ].includes(path)
      ? { "X-Account": tabAccount }
      : {}),
    "X-CSRFToken": document.cookie.match(/mr_csrf=([^;]+)/)?.[1] || "",
    "Content-Type": "application/json",
    ...(path.startsWith("auth/") ? {} : { "Idempotency-Key": key }),
  };
  if (path.startsWith("shifts?") || path.endsWith("/manifest?driver=1"))
    headers["X-Manifest-Device"] = device;
  const timeout = AbortSignal.timeout(10000);
  const r = await fetch("/api/v1/" + path, {
    method: body ? "POST" : "GET",
    headers,
    body: JSON.stringify(body),
    signal:
      signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const result = await r.json().catch(() => {
    // Headers can arrive before a connection drops. A truncated success
    // leaves the write unconfirmed, just like a missing response.
    if (r.ok) throw new Error("Ответ сервера получен не полностью.");
    if (r.status === 403)
      return {
        error: "Сервер отклонил запрос. Обновите страницу и попробуйте снова.",
      };
    return { error: "Сервер недоступен. Повторите позже" };
  });
  signal?.throwIfAborted();
  if (!r.ok || result.error)
    throw Object.assign(new Error(result.error), {
      status: r.status,
      code: result.code,
    });
  if (
    path === "me" &&
    owner !== localStorage.mrAccount &&
    String(result.id || "") !== localStorage.mrAccount
  )
    throw Object.assign(new Error("Аккаунт изменился"), { status: 401 });
  if (
    path === "me" ||
    path === "auth/login" ||
    (path === "auth/confirm" && !result.resetToken) ||
    path === "auth/logout"
  ) {
    const uid = String(result.id || "");
    tabAccount = uid;
    if (uid !== localStorage.mrAccount) {
      localStorage.mrAccount = uid;
      await purgeCopies(uid);
    }
  }
  return result;
}
export const db = openDB("marshrut", 1, {
  upgrade(d) {
    d.createObjectStore("local");
  },
});
// A failed session must never erase the only copy of a boarding event.
function journal(item: Data) {
  return {
    driver: item.driver,
    assignment: item.assignment,
    company: item.company,
    pending: item.pending,
  };
}
export async function purgeCopies(uid: string) {
  const store = await db;
  const tx = store.transaction("local", "readwrite");
  let cursor = await tx.store.openCursor();
  while (cursor) {
    const item = cursor.value;
    if (
      cursor.key !== "key" &&
      (!uid ||
        String(item.driver || item.owner || "") !== uid ||
        Date.now() - (item.saved || item.at || 0) >= 43200000)
    ) {
      if (item.pending?.length) await cursor.update(journal(item));
      else await cursor.delete();
    }
    cursor = await cursor.continue();
  }
  await tx.done;
}
export async function cached(id: number) {
  const owner = localStorage.mrAccount;
  const item = await (await db).get("local", "trip" + id);
  if (!item || item.driver !== Number(owner)) return;
  if (Date.now() - item.saved < 43200000) return item;
  if (item.saved) await purgeCopies(owner);
}
async function contactKey() {
  return navigator.locks.request("contactKey", async () => {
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
  });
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
    if (
      person?.online &&
      (d.kind === "paid" || (d.kind === "undo" && d.field === "paid"))
    )
      continue;
    if (person) {
      if (d.kind === "undo") delete person[d.field];
      else person[d.kind] = true;
    }
    if (d.kind === "depart" && copy.state.index === copy.stops.length - 1)
      copy.state.phase = "done";
    if (d.kind === "ready") copy.state.checked = true;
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
    if (
      action.index !== projection(m).state.index ||
      action.assignment !== m.assignment
    )
      throw Error("Список изменился. Сверьте остановку");
    if (
      action.kind === "paid" ||
      (action.kind === "undo" && action.field === "paid")
    ) {
      if (!m.paymentVersion)
        throw Error("Обновите ведомость перед отметкой оплаты");
      if (m.people.find((p: Data) => p.id === action.seatId)?.online)
        throw Error("Билет оплачен онлайн");
    }
    const event = {
      ...(await protect(action)),
      device,
      trip: id,
      assignment: m.assignment,
      rev: m.rev,
      index: projection(m).state.index || 0,
      key: requestId(),
      seq:
        Math.max(
          Number(localStorage.seq || 0),
          m.state.seq || 0,
          m.pending.at(-1)?.seq || 0,
        ) + 1,
      at: Date.now(),
    };
    localStorage.seq = event.seq;
    m.pending.push(event);
    const same = m.driver === Number(localStorage.mrAccount);
    await (await db).put("local", same ? m : journal(m), "trip" + id);
    if (!same) throw Error("Сеанс изменился. Отметка сохранена у водителя.");
    return m;
  });
}
export async function discardConflict(id: number, expected: string) {
  return navigator.locks.request("trip" + id, async () => {
    const saved = await (await db).get("local", "trip" + id);
    if (
      saved?.driver !== Number(localStorage.mrAccount) ||
      saved?.pending?.[0]?.key !== expected
    )
      return;
    saved.pending.shift();
    await (await db).put("local", saved, "trip" + id);
  });
}
// LAN previews without Web Locks must not write a shared offline journal.
export function onlineOnly() {
  return !navigator.locks || !crypto.subtle;
}
async function fetchManifest(id: number, owner: number, save: boolean) {
  const download = async () => {
    const snapshot: components["schemas"]["Manifest"] & Data = await api(
      "trips/" + id + "/manifest?driver=1",
    );
    if (snapshot.driver !== owner || owner !== Number(localStorage.mrAccount))
      throw Object.assign(Error("Сеанс изменился"), { status: 401 });
    snapshot.pending = [];
    if (save) await (await db).put("local", snapshot, "trip" + id);
    return snapshot;
  };
  let snapshot = await download();
  if (
    (snapshot.state as Data).handover > ((snapshot.state as Data).received || 0)
  ) {
    await api("ack", {
      trip: id,
      device,
      assignment: snapshot.assignment,
      rev: snapshot.rev,
    });
    snapshot = await download();
  }
  for (const p of (snapshot.state as Data).waiting || []) {
    if (!(snapshot.state as Data).waiting?.includes(p)) continue;
    await api("manifest-receipts", {
      trip: id,
      device,
      assignment: snapshot.assignment,
      rev: snapshot.rev,
      order: p,
    });
    snapshot = await download();
  }
  return snapshot;
}
export async function sync(id: number) {
  if (onlineOnly())
    return fetchManifest(id, Number(localStorage.mrAccount), false);
  return navigator.locks.request("trip" + id, async () => {
    const store = await db,
      key = "trip" + id,
      owner = Number(localStorage.mrAccount),
      m = await store.get("local", key);
    if (!owner) throw Object.assign(Error("Войдите снова"), { status: 401 });
    if (m?.pending?.length && m.driver !== owner)
      throw Error(
        "Есть несверенные отметки прежнего водителя. Нужна передача смены.",
      );
    try {
      while (m?.pending.length) {
        if (owner !== Number(localStorage.mrAccount))
          throw Object.assign(Error("Сеанс изменился"), { status: 401 });
        const d = await restore(m.pending[0]);
        await api(
          d.kind === "phone" ? "trips/" + id + "/phone-orders" : "sync",
          d,
          d.key,
        );
        m.pending.shift();
        await store.put(
          "local",
          owner === Number(localStorage.mrAccount) ? m : journal(m),
          key,
        );
      }
      return await fetchManifest(id, owner, true);
    } catch (e: any) {
      if (e.status === 401 || e.status === 403) {
        if (m?.pending?.length) await store.put("local", journal(m), key);
        else await store.delete("local", key);
      }
      if (
        [400, 409].includes(e.status) ||
        (e.status === 403 && e.code === "DENIED")
      )
        e.rejected = m?.pending?.[0]?.key;
      throw e;
    }
  });
}
