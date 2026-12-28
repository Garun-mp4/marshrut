type Area = "localStorage" | "sessionStorage";

// Storage can be unavailable even while the rest of the page is online.
export function readDraft<T>(
  key: string,
  area: Area = "sessionStorage",
): T | null {
  try {
    const value = JSON.parse(window[area].getItem(key) || "null");
    return value && typeof value === "object" && !Array.isArray(value)
      ? value
      : null;
  } catch {
    return null;
  }
}

export function writeDraft(
  key: string,
  value: unknown,
  area: Area = "sessionStorage",
) {
  try {
    if (value == null) window[area].removeItem(key);
    else window[area].setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
