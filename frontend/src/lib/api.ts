import axios, { type InternalAxiosRequestConfig } from 'axios';
import { clearSession, readSession, replaceSession } from './session';

type TabRequest = InternalAxiosRequestConfig & { sessionId?: string; retried?: boolean };
export const api = axios.create({ baseURL: '/v1' });
let refreshing: { id: string; promise: Promise<boolean> } | undefined;

api.interceptors.request.use((config: TabRequest) => {
  const session = readSession();
  if (config.sessionId && config.sessionId !== session?.id) throw new axios.CanceledError('The tab changed accounts');
  config.sessionId = session?.id;
  if (session) config.headers.Authorization = `Bearer ${session.accessToken}`;
  if (['post', 'patch', 'delete'].includes(config.method ?? '')) config.headers['Idempotency-Key'] ??= crypto.randomUUID();
  return config;
});

api.interceptors.response.use(undefined, async (error) => {
  const config: TabRequest | undefined = error.config;
  const session = readSession();
  if (error.response?.status !== 401 || !config || config.retried || !session || config.sessionId !== session.id) throw error;
  config.retried = true;
  if (refreshing?.id !== session.id) {
    const id = session.id;
    const promise = axios.post('/v1/auth/refresh', { refreshToken: session.refreshToken })
      .then(({ data }) => {
        const replaced = replaceSession(id, data);
        if (!replaced) void revokeSession(data);
        return replaced;
      })
      .catch(() => {
        if (readSession()?.id === id) {
          clearSession(id);
          window.location.assign('/login');
        }
        return false;
      })
      .finally(() => { if (refreshing?.id === id) refreshing = undefined; });
    refreshing = { id, promise };
  }
  if (await refreshing.promise) return api(config);
  throw error;
});

export function endTabSession() {
  const session = readSession();
  if (!session) return;
  clearSession(session.id);
  void revokeSession(session);
}

type SessionTokens = { refreshToken: string; accessToken: string };

function postLogout(session: SessionTokens) {
  return axios.post('/v1/auth/logout', { refreshToken: session.refreshToken },
    { headers: { Authorization: `Bearer ${session.accessToken}` } });
}

async function revokeSession(session: SessionTokens) {
  try {
    await postLogout(session);
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      await axios.post<SessionTokens>('/v1/auth/refresh', { refreshToken: session.refreshToken })
        .then(({ data }) => postLogout(data)).catch(() => undefined);
    }
  }
}
