import { renderPrintBadge } from './print-badge';

it('prints a self-contained badge with real codes, the Bangalore timezone and escaped visitor fields', async () => {
  const html = await renderPrintBadge({
    name: '<script>alert(1)</script>', company: 'R&D', visitorType: 'Pilot', host: 'Test Host', branch: 'Bengaluru HQ',
    badgeNo: 'TENA-TEST123', visitId: '1234abcd-1234-1234-1234-12345678abcd',
    expires: new Date('2026-12-15T07:00:00Z'), qrToken: 'v1|synthetic-pass-for-print',
  });
  expect(html).toContain('<h1>VISITOR PASS</h1>');
  expect(html).toContain('<div class="category">Pilot</div>');
  expect(html).toContain('Bengaluru HQ');
  expect(html).toMatch(/12:30:00\s*pm IST/i);
  expect(html).toContain('ID: 1234ABCD');
  expect(html).toContain('TENA-TEST123');
  expect(html).toContain('R&amp;D');
  expect(html).toContain('&lt;script&gt;');
  expect(html).not.toContain('<script>');
  expect(html).toMatch(/aria-label="Visit QR code"><svg/);
  expect(html).toMatch(/aria-label="Badge barcode"><svg/);
  expect(html).not.toContain('<img ');
});


it('places the captured visitor face photo beside the visit QR code', async () => {
  const facePhoto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==';
  const html = await renderPrintBadge({
    name: 'Alex Visitor', host: 'Test Host', branch: 'Bengaluru HQ', badgeNo: 'TENA-FACE01',
    visitId: '1234abcd-1234-1234-1234-12345678abcd', expires: new Date('2026-12-15T07:00:00Z'),
    qrToken: 'v1|synthetic-pass-for-face', facePhoto,
  });
  expect(html).toContain('img-src data:');
  expect(html).toContain('<div class="portrait"><img src="' + facePhoto + '"');
  expect(html).toContain('aria-label="Visit QR code"');
});


it('keeps the visitor type visible and reserves a stable portrait slot when no photo was captured', async () => {
  const html = await renderPrintBadge({
    name: 'Alex Visitor', visitorType: 'Auditor', host: 'Test Host', branch: 'Bengaluru HQ', badgeNo: 'TENA-NOPHOTO',
    visitId: '1234abcd-1234-1234-1234-12345678abcd', expires: new Date('2026-12-15T07:00:00Z'),
    qrToken: 'v1|synthetic-pass-without-photo',
  });
  expect(html).toContain('<div class="category">Auditor</div>');
  expect(html).toContain('<div class="portrait" aria-hidden="true"></div>');
  expect(html).toContain('aria-label="Visit QR code"');
  expect(html).not.toContain('<img ');
});

it.each(['Pilot', 'Contractor', 'Family', 'Auditor', 'Govt Delegate', 'General'])(
  'prints the selected visitor type %s without changing the badge layout',
  async visitorType => {
    const html = await renderPrintBadge({
      name: 'Visitor', visitorType, host: 'Host', branch: 'Bengaluru', badgeNo: 'TENA-TYPE01',
      visitId: '1234abcd-1234-1234-1234-12345678abcd', expires: new Date('2026-12-15T07:00:00Z'),
      qrToken: 'v1|synthetic-pass-type',
    });
    expect(html).toContain('<div class="category">' + visitorType + '</div>');
    expect(html).toContain('class="qr"');
    expect(html).toContain('class="portrait"');
  },
);

it('defaults an absent visitor type to General', async () => {
  const html = await renderPrintBadge({
    name: 'Visitor', host: 'Host', branch: 'Bengaluru', badgeNo: 'TENA-DEFAULT',
    visitId: '1234abcd-1234-1234-1234-12345678abcd', expires: new Date('2026-12-15T07:00:00Z'),
    qrToken: 'v1|synthetic-pass-default',
  });
  expect(html).toContain('<div class="category">General</div>');
});

it('uses a square portrait crop and responsive print sizing for phones and tablets', async () => {
  const html = await renderPrintBadge({
    name: 'Alex Visitor', host: 'Test Host', branch: 'Bengaluru HQ', badgeNo: 'TENA-SQUARE',
    visitId: '1234abcd-1234-1234-1234-12345678abcd', expires: new Date('2026-12-15T07:00:00Z'),
    qrToken: 'v1|synthetic-pass-square',
    facePhoto: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==',
  });
  expect(html).toContain('name="viewport" content="width=device-width, initial-scale=1"');
  expect(html).toContain('width:min(98vw,850px)');
  expect(html).toMatch(/\.portrait\{[^}]*aspect-ratio:1;[^}]*border-radius:0;[^}]*overflow:hidden/);
  expect(html).toContain('.portrait img{display:block;width:100%;height:100%;object-fit:cover}');
  expect(html).toContain('@media print');
  expect(html).toContain('@page{size:100mm 78mm;margin:2mm}');
});
