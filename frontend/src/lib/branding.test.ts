import { describe, expect, it } from 'vitest';
import { brandingDefaults, normalizeBrandingSettings } from './branding';
describe('branding settings compatibility', () => {
  it('fills new appearance settings when loading an older saved record', () => {
    const value = normalizeBrandingSettings({ headline: 'Visitor operations', logo: null });
    expect(value.primaryAccentColor).toBe(brandingDefaults.primaryAccentColor);
    expect(value.brandName).toBe(brandingDefaults.brandName);
  });
  it('preserves persisted brand color and display name', () => {
    const value = normalizeBrandingSettings({ primaryAccentColor: '#0ea5e9', brandName: 'HATSOFF VMS' });
    expect(value.primaryAccentColor).toBe('#0ea5e9');
    expect(value.brandName).toBe('HATSOFF VMS');
  });
});
