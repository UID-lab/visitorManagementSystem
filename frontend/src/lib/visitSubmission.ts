import { useRef } from 'react';
import type { CreatedPass } from '../ui/components';
import { api } from './api';

export function useVisitSubmission() {
  const attempt = useRef<{ fingerprint: string; key: string; body: object }>();
  return async (details: object, walkIn = false) => {
    const fingerprint = JSON.stringify(details);
    if (attempt.current?.fingerprint !== fingerprint) {
      const now = Date.now();
      const body = walkIn ? {
        ...details, scheduledStart: new Date(now).toISOString(), scheduledEnd: new Date(now + 4 * 3600e3).toISOString(),
      } : details;
      attempt.current = { fingerprint, key: crypto.randomUUID(), body };
    }
    const submitted = attempt.current;
    const { data } = await api.post<CreatedPass>('/visits', submitted.body, { headers: { 'Idempotency-Key': submitted.key } });
    if (attempt.current === submitted) attempt.current = undefined;
    return data;
  };
}
