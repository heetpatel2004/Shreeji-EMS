export const AUTH_UNLOAD_MARKER_KEY = 'ems.auth.unload_at';
export const AUTH_RELOAD_GRACE_MS = 5_000;

/**
 * Returns true for Supabase Auth storage keys (`sb-<ref>-auth-token*`).
 */
export function isSupabaseAuthStorageKey(key: string): boolean {
  return key.startsWith('sb-') && key.includes('-auth-token');
}

function safeGetStorage(kind: 'localStorage' | 'sessionStorage'): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window[kind];
  } catch {
    return null;
  }
}

/**
 * Removes all Supabase Auth entries from the given browser Storage instance.
 */
export function clearSupabaseAuthKeys(storage: Storage | null | undefined): void {
  if (!storage) {
    return;
  }
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && isSupabaseAuthStorageKey(key)) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

/**
 * Clears Supabase Auth tokens from both localStorage and sessionStorage.
 */
export function clearAllSupabaseAuthStorage(): void {
  clearSupabaseAuthKeys(safeGetStorage('localStorage'));
  clearSupabaseAuthKeys(safeGetStorage('sessionStorage'));
}

export function getNavigationType(): string {
  if (typeof window === 'undefined') {
    return 'navigate';
  }
  try {
    const entries = window.performance?.getEntriesByType?.('navigation');
    const first = entries?.[0] as PerformanceNavigationTiming | undefined;
    return first?.type ?? 'navigate';
  } catch {
    return 'navigate';
  }
}

/**
 * Stamps the current tab's sessionStorage right before unload so a later
 * session restore ("Continue where you left off" / Reopen closed tab) can be
 * distinguished from an immediate in-tab page reload (F5).
 */
export function markAuthSessionUnloading(
  now: number = Date.now(),
  sessionStorage: Storage | null | undefined = safeGetStorage('sessionStorage'),
): void {
  if (!sessionStorage) {
    return;
  }
  try {
    sessionStorage.setItem(AUTH_UNLOAD_MARKER_KEY, String(now));
  } catch {
    // Ignore storage write errors
  }
}

export interface PrepareAuthStorageOptions {
  localStorage?: Storage | null;
  sessionStorage?: Storage | null;
  navigationType?: string;
  now?: number;
}

/**
 * Prepares `sessionStorage` as the Supabase Auth token store so sessions clear
 * automatically when the user closes the tab or browser, including browsers
 * with "Continue where you left off" / tab-restore enabled, while keeping quick
 * in-tab refreshes (F5) signed in.
 */
export function prepareSessionScopedAuthStorage(
  options: PrepareAuthStorageOptions = {},
): Storage | undefined {
  const local =
    options.localStorage !== undefined ? options.localStorage : safeGetStorage('localStorage');
  const session =
    options.sessionStorage !== undefined
      ? options.sessionStorage
      : safeGetStorage('sessionStorage');

  // Remove any legacy localStorage tokens from earlier builds so closed tabs stay signed out.
  clearSupabaseAuthKeys(local);

  if (!session) {
    return undefined;
  }

  try {
    const unloadedAtRaw = session.getItem(AUTH_UNLOAD_MARKER_KEY);
    session.removeItem(AUTH_UNLOAD_MARKER_KEY);

    if (unloadedAtRaw !== null) {
      const navType = options.navigationType ?? getNavigationType();
      const now = options.now ?? Date.now();
      const unloadedAt = Number(unloadedAtRaw);
      const elapsedMs = Number.isFinite(unloadedAt) ? now - unloadedAt : Number.POSITIVE_INFINITY;
      const isQuickInTabTransition =
        (navType === 'reload' || navType === 'navigate') &&
        elapsedMs >= 0 &&
        elapsedMs <= AUTH_RELOAD_GRACE_MS;

      if (!isQuickInTabTransition) {
        clearSupabaseAuthKeys(session);
      }
    }
  } catch {
    return session;
  }

  return session;
}
