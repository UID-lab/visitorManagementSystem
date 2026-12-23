import { describe, expect, it } from 'vitest';
import { accentPairLabel, brandingDefaults, brandingImageLimits, normalizeBrandingSettings } from './branding';
describe('branding settings compatibility', () => {
  it('fills new appearance settings when loading an older saved record', () => {
    const value = normalizeBrandingSettings({ headline: 'Visitor operations', logo: null });
    expect(value.primaryAccentColor).toBe(brandingDefaults.primaryAccentColor);
    expect(value.secondaryAccentColor).toBe('#06b6d4');
    expect(value.brandName).toBe(brandingDefaults.brandName);
  });
  it('labels the reference accent pair and exposes the reference image limits', () => {
    expect(accentPairLabel('#0EA5E9', '#06B6D4')).toBe('Teal (#0ea5e9 / #06b6d4)');
    expect(accentPairLabel('#123456', '#abcdef')).toBe('Custom (#123456 / #abcdef)');
    expect(brandingImageLimits).toEqual({ mediaBytes: 5_000_000, logoBytes: 1_000_000 });
  });
  it('preserves persisted brand color and display name', () => {
    const value = normalizeBrandingSettings({ primaryAccentColor: '#0ea5e9', brandName: 'HATSOFF VMS' });
    expect(value.primaryAccentColor).toBe('#0ea5e9');
    expect(value.brandName).toBe('HATSOFF VMS');
  });
});
