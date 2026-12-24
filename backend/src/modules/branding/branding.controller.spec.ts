import { BrandingController, validateBrandingImage } from './branding.controller';

const dataUrl = (type: string, bytes: Buffer) => `data:image/${type};base64,${bytes.toString('base64')}`;

describe('branding reference settings', () => {
  it('accepts safe SVG logos and rejects script-bearing SVG', () => {
    const safe = dataUrl('svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><text>HATSOFF</text></svg>'));
    const unsafe = dataUrl('svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
    expect(validateBrandingImage(safe, 'logo')).toBe(safe);
    expect(() => validateBrandingImage(unsafe, 'logo')).toThrow('safe SVG logo');
    expect(() => validateBrandingImage(safe, 'media')).toThrow('JPEG, PNG or WebP');
  });

  it('enforces the 5 MB media and 1 MB logo limits', () => {
    const pngHeader = Buffer.from('89504e470d0a1a0a', 'hex');
    const media = dataUrl('png', Buffer.concat([pngHeader, Buffer.alloc(5_000_001 - pngHeader.length)]));
    const logo = dataUrl('png', Buffer.concat([pngHeader, Buffer.alloc(1_000_001 - pngHeader.length)]));
    expect(() => validateBrandingImage(media, 'media')).toThrow('under 5 MB');
    expect(() => validateBrandingImage(logo, 'logo')).toThrow('under 1 MB');
  });

  it('persists both accent colors for a Super Admin', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ 1: 1 }])
      .mockResolvedValue([]);
    const db = { transaction: jest.fn(async (callback: any) => callback({ query })) };
    const controller = new BrandingController(db as any);
    const result = await controller.update(
      { user: { userId: 'admin-1', tenantId: 'tenant-1' } } as any,
      {
        headline: 'Visitor operations',
        announcement: 'Register guests',
        syncHero: true,
        position: 'center',
        hero: null,
        overview: null,
        logo: null,
        primaryAccentColor: '#0ea5e9',
        secondaryAccentColor: '#06b6d4',
        brandName: 'HATSOFF Visitor Management',
      } as any,
    );
    expect(result.settings).toMatchObject({
      primaryAccentColor: '#0ea5e9',
      secondaryAccentColor: '#06b6d4',
    });
    expect(JSON.parse(query.mock.calls[1][1][2])).toMatchObject({
      primaryAccentColor: '#0ea5e9',
      secondaryAccentColor: '#06b6d4',
    });
  });
});
