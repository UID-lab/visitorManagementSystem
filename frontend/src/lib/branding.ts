import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export interface BrandingSettings {
  headline: string;
  announcement: string;
  syncHero: boolean;
  position: 'center' | 'left' | 'right';
  hero: string | null;
  overview: string | null;
  logo: string | null;
}

export interface BrandingResponse {
  revision: string;
  updatedAt?: string;
  settings: BrandingSettings | null;
  unchanged?: boolean;
}

export const brandingKey = ['branding'];
export const brandingDefaults: BrandingSettings = {
  headline: 'Visitor operations',
  announcement: 'Register guests, manage gate access, and see who’s on site from one workspace.',
  syncHero: true, position: 'center', hero: null, overview: null, logo: null,
};
export const defaultHero = '/hatsoff-simulator.webp';

export function useBranding() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: brandingKey,
    async queryFn({ signal }) {
      const previous = client.getQueryData<BrandingResponse>(brandingKey);
      const { data } = await api.get<BrandingResponse>('/branding', { signal, params: { revision: previous?.revision } });
      return data.unchanged && previous ? previous : data;
    },
    refetchInterval: 2000,
    staleTime: 1000,
  });
  return { ...query, settings: query.data?.settings ?? brandingDefaults };
}
