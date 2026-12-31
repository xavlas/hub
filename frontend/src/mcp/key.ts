// The person key: typed once at opening, kept in sessionStorage only (never a cookie, never a URL), so it goes away
// with the tab. Storage can throw (private mode, blocked site data): the key then lives in memory for the tab.
const STORAGE_KEY = "kanopai.key";

let memory: string | null = null;
const listeners = new Set<() => void>();

export function readKey(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEY) ?? memory;
  } catch {
    return memory;
  }
}

export function storeKey(key: string): void {
  memory = key;
  try {
    sessionStorage.setItem(STORAGE_KEY, key);
  } catch {
    // memory only
  }
}

export function clearKey(): void {
  memory = null;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // memory only
  }
}

/** Called when the hub refuses the stored key (UNAUTHENTICATED): the key gate asks for it again. */
export function onKeyRejected(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function keyRejected(): void {
  clearKey();
  for (const l of listeners) l();
}
