export function readStoredList<T>(key: string): T[] {
  return JSON.parse(localStorage.getItem(key) || "[]") as T[];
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
