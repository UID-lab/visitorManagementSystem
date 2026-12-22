import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { readSession } from './session';
import { api } from './api';

export interface BrandingSettings {
  headline: string;
  announcement: string;
  syncHero: boolean;
  position: 'center' | 'left' | 'right';
  hero: string | null;
  overview: string | null;
  logo: string | null;
  primaryAccentColor: string;
  brandName: string;
}

export interface BrandingResponse {
  revision: string;
  updatedAt?: string;
  settings: BrandingSettings | null;
  unchanged?: boolean;
}

const publicBranding = axios.create({ baseURL: '/v1' });
export const brandingDefaults: BrandingSettings = {
  headline: 'Visitor operations',
  announcement: 'Register guests, manage gate access, and see who’s on site from one workspace.',
  syncHero: true, position: 'center', hero: null, overview: null, logo: null,
  primaryAccentColor: '#0ea5e9', brandName: 'HATSOFF Visitor Management',
};
export const defaultHero = '/hatsoff-simulator.webp';

export function normalizeBrandingSettings(value: Partial<BrandingSettings> | null | undefined): BrandingSettings {
  return { ...brandingDefaults, ...(value ?? {}) };
}

export function useBranding(publicOnly = false) {
  const client = useQueryClient();
  const sessionId = publicOnly ? undefined : readSession()?.id;
  const brandingKey = ['branding', sessionId ?? 'public'];
  const http = sessionId ? api : publicBranding;
  const query = useQuery({
    queryKey: brandingKey,
    async queryFn({ signal }) {
      const previous = client.getQueryData<BrandingResponse>(brandingKey);
      const { data } = await http.get<BrandingResponse>('/branding', { signal, params: { revision: previous?.revision } });
      return data.unchanged && previous ? previous : data;
    },
    refetchInterval: 2000,
    staleTime: 1000,
  });
  return { ...query, brandingKey, ready: query.isSuccess || query.isError, settings: normalizeBrandingSettings(query.data?.settings) };
}
