// Damaged settings must not stop Studio from opening. Fall back to defaults.
function readStoredJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch (error) {
    console.warn("Ignored damaged setting " + key, error);
    return null;
  }
}

export function readStoredList<T>(key: string): T[] {
  const value = readStoredJson(key);
  return Array.isArray(value) ? (value as T[]) : [];
}

export function readStoredRecord<T extends object>(
  key: string,
): Record<string, T> {
  const value = readStoredJson(key);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter(
      ([, entry]) => entry && typeof entry === "object",
    ),
  );
}

// Windows share these lists. Change the stored list, not this window's copy,
// so an entry saved in another window survives.
export function updateStoredList<T>(
  key: string,
  change: (items: T[]) => T[],
): T[] {
  const next = change(readStoredList<T>(key));
  localStorage.setItem(key, JSON.stringify(next));
  return next;
}
