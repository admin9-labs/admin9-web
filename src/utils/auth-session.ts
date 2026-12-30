export interface AuthSessionSnapshot {
  generation: string;
  token: string | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AuthSessionState {
  snapshot(): AuthSessionSnapshot;
  pageGeneration(): string;
  beginSession(token: string, expectedGeneration: string): AuthSessionSnapshot | null;
  replaceToken(expected: AuthSessionSnapshot, token: string): boolean;
  clearSession(expected: AuthSessionSnapshot): boolean;
}

export interface RetryRequestState {
  status?: number;
  retried: boolean;
  path: string;
  generation?: string;
  token?: string | null;
}

export type SessionRetryDecision = 'fail' | 'replay' | 'refresh';
export type IdentityLoadFailureDecision = 'retry' | 'unauthenticated' | 'unavailable';

export function sessionMatches(left: AuthSessionSnapshot, right: AuthSessionSnapshot) {
  return left.generation === right.generation && left.token === right.token;
}

export function sessionBelongsToGeneration(session: AuthSessionSnapshot, generation: string) {
  return session.generation === generation;
}

export function shouldRetryIdentityLoad(
  attempt: number,
  requestSession: AuthSessionSnapshot,
  currentSession: AuthSessionSnapshot
) {
  return attempt < 1 && !!currentSession.token && !sessionMatches(requestSession, currentSession);
}

export function identityLoadFailureDecision(
  requestSession: AuthSessionSnapshot,
  currentSession: AuthSessionSnapshot,
  invalidatesSession: boolean
): IdentityLoadFailureDecision {
  if (currentSession.token && !sessionMatches(currentSession, requestSession)) return 'retry';
  if (!currentSession.token || invalidatesSession) return 'unauthenticated';
  return 'unavailable';
}

export async function completeLogoutAttempt(
  remoteLogout: () => Promise<unknown>,
  clearRequestedSession: () => boolean,
  clearLoginGeneration: () => boolean
) {
  try {
    await remoteLogout();
  } catch (error) {
    return clearLoginGeneration() ? { confirmed: false, error } : null;
  }
  if (clearRequestedSession()) return { confirmed: true };
  // Logout confirmed only the old token if a refresh completed in flight.
  return clearLoginGeneration() ? { confirmed: false } : null;
}

const NON_REPLAYABLE_AUTH_PATHS = new Set(['/auth/login', '/auth/refresh', '/auth/logout']);

function normalizedPath(path: string) {
  try {
    return new URL(path, 'http://admin9.local').pathname;
  } catch {
    return path.split('?')[0];
  }
}

export function sessionRetryDecision(request: RetryRequestState, current: AuthSessionSnapshot): SessionRetryDecision {
  if (
    request.status !== 401 ||
    request.retried ||
    NON_REPLAYABLE_AUTH_PATHS.has(normalizedPath(request.path)) ||
    !current.token
  ) {
    return 'fail';
  }
  const requestSession = { generation: request.generation ?? '', token: request.token ?? null };
  if (!sessionBelongsToGeneration(current, requestSession.generation)) return 'fail';
  if (!sessionMatches(requestSession, current)) return 'replay';
  return 'refresh';
}

export function createAuthSessionState(
  storage: StorageLike,
  sessionKey: string,
  legacyTokenKey: string,
  createGeneration: () => string
): AuthSessionState {
  const write = (session: AuthSessionSnapshot) => {
    storage.setItem(sessionKey, JSON.stringify(session));
    if (session.token) storage.setItem(legacyTokenKey, session.token);
    else storage.removeItem(legacyTokenKey);
  };
  const snapshot = (): AuthSessionSnapshot => {
    const raw = storage.getItem(sessionKey);
    if (raw) {
      try {
        const value = JSON.parse(raw) as Partial<AuthSessionSnapshot>;
        if (typeof value.generation === 'string' && (value.token === null || typeof value.token === 'string')) {
          return { generation: value.generation, token: value.token ?? null };
        }
      } catch {
        // Migrate malformed or legacy session state below.
      }
    }
    const migrated = { generation: createGeneration(), token: storage.getItem(legacyTokenKey) };
    write(migrated);
    return migrated;
  };
  let pageGeneration = snapshot().generation;
  const matches = (expected: AuthSessionSnapshot) => {
    const current = snapshot();
    return pageGeneration === expected.generation && sessionMatches(current, expected);
  };

  return {
    snapshot,
    pageGeneration: () => pageGeneration,
    beginSession(token, expectedGeneration) {
      if (!token || pageGeneration !== expectedGeneration || snapshot().generation !== expectedGeneration) return null;
      const next = { generation: createGeneration(), token };
      write(next);
      pageGeneration = next.generation;
      return next;
    },
    replaceToken(expected, token) {
      if (!token || !matches(expected)) return false;
      write({ generation: expected.generation, token });
      return true;
    },
    clearSession(expected) {
      if (!matches(expected)) return false;
      const generation = createGeneration();
      write({ generation, token: null });
      pageGeneration = generation;
      return true;
    },
  };
}
