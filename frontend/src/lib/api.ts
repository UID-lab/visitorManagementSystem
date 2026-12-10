import axios from 'axios';

export const api = axios.create({ baseURL: '/v1' });

// Auth: refresh-rotation interceptor. A 401 triggers one refresh attempt;
// if the refresh itself 401s (replay/revocation), force re-login.
let refreshing: Promise<void> | null = null;

api.interceptors.request.use((cfg) => {
  cfg.headers.Authorization = `Bearer ${localStorage.getItem('at')}`;
  if (['post', 'patch'].includes(cfg.method ?? '')) {
    cfg.headers['Idempotency-Key'] ??= crypto.randomUUID();
  }
  return cfg;
});

api.interceptors.response.use(undefined, async (err) => {
  if (err.response?.status === 401 && !err.config._retried) {
    err.config._retried = true;
    refreshing ??= (async () => {
      const rt = localStorage.getItem('rt');
      const { data } = await axios.post('/v1/auth/refresh', { refreshToken: rt });
      localStorage.setItem('at', data.accessToken);
      localStorage.setItem('rt', data.refreshToken);
    })().catch(() => { ['at', 'rt', 'user'].forEach(key => localStorage.removeItem(key)); location.href = '/login'; }).finally(() => { refreshing = null; });
    await refreshing;
    return api(err.config);
  }
  throw err;
});
