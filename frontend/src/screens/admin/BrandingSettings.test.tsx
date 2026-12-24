import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-query', () => ({
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQueryClient: () => ({
    cancelQueries: vi.fn(),
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(),
  }),
}));

vi.mock('../../lib/branding', async importOriginal => {
  const actual = await importOriginal<typeof import('../../lib/branding')>();
  return {
    ...actual,
    useBranding: () => ({
      settings: actual.brandingDefaults,
      brandingKey: ['branding', 'test'],
      isLoading: false,
      isError: false,
      data: { revision: 'test', settings: actual.brandingDefaults },
    }),
  };
});

import { BrandingSettings } from './BrandingSettings';

describe('Super Admin branding settings reference layout', () => {
  it('renders the reference headings, controls and helper text', () => {
    const html = renderToStaticMarkup(<BrandingSettings />);

    expect(html).toContain('System branding &amp; media');
    expect(html).toContain('Manage your organization&#x27;s logo, sign-in imagery, and overview announcement.');
    expect(html).toContain('Saved changes update instantly across all user roles.');
    expect(html).toContain('Sign-in &amp; Overview Media');
    expect(html).toContain('Current sign-in background - Flight Simulator Hangar');
    expect(html).toContain('View full');
    expect(html).toContain('Replace');
    expect(html).toContain('Delete');
    expect(html).toContain('Upload new media');
    expect(html).toContain('Recommended: 1920x1080 px - Max 5MB - JPG, PNG, WebP');
    expect(html).toContain('Use the same image on Overview banner');
    expect(html).toContain('18 / 60');
    expect(html).toContain('Corporate Identity &amp; Announcements');
    expect(html).toContain('Organization Logo');
    expect(html).toContain('Upload logo');
    expect(html).toContain('Remove logo');
    expect(html).toContain('SVG or PNG with transparent background - Max 1MB');
    expect(html).toContain('Overview Announcement');
    expect(html).toContain('78 / 200');
    expect(html).toContain('aria-label="Bold announcement text"');
    expect(html).toContain('aria-label="Italic announcement text"');
    expect(html).toContain('aria-label="Add announcement link"');
    expect(html).toContain('Portal Theme Accents');
    expect(html).toContain('Teal (#0ea5e9 / #06b6d4)');
    expect(html).toContain('Brand Name Display');
    expect(html).toContain('accept="image/svg+xml,image/jpeg,image/png,image/webp"');
  });
});
