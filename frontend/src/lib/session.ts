type Tokens = { accessToken: string; refreshToken: string };
type Session = Tokens & { id: string };
const key = 'vms-tab-session';

export function readSession(): Session | null {
  const value = sessionStorage.getItem(key);
  if (!value) return null;
  try { return JSON.parse(value) as Session; }
  catch { sessionStorage.removeItem(key); return null; }
}

export function startSession(tokens: Tokens) {
  sessionStorage.setItem(key, JSON.stringify({
    id: crypto.randomUUID(), accessToken: tokens.accessToken, refreshToken: tokens.refreshToken,
  }));
}

export function replaceSession(id: string, tokens: Tokens) {
  if (readSession()?.id !== id) return false;
  sessionStorage.setItem(key, JSON.stringify({ id, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }));
  return true;
}

export function clearSession(id: string) {
  if (readSession()?.id === id) sessionStorage.removeItem(key);
}

export function clearLegacyCredentials() {
  ['at', 'rt', 'user'].forEach(name => localStorage.removeItem(name));
}
