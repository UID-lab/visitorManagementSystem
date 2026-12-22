import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PassSummary, type CreatedPass } from './components';

const pass: CreatedPass = {
  qrToken: 'v1|test-pass-token',
  hostName: 'Test Host',
  branchName: 'Bengaluru HQ',
  visit: { status: 'APPROVED', scheduledStart: '2026-12-22T04:00:00.000Z', scheduledEnd: '2026-12-22T06:00:00.000Z' },
};

describe('shared printable registration pass', () => {
  it('renders the selected visitor type and captured face beside the QR code', () => {
    const facePhoto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==';
    const html = renderToStaticMarkup(<PassSummary title="Visit registered" instructions="Share this pass." pass={pass}
      visitor="Alex Visitor" visitorType="Pilot" facePhoto={facePhoto}><span>Back</span></PassSummary>);
    expect(html).toContain('Visitor type');
    expect(html).toContain('Pilot');
    expect(html).toContain('alt="Visitor face"');
    expect(html).toContain(facePhoto);
    expect(html).toContain('Visitor check-in QR code');
    expect(html).toContain('Print pass');
  });

  it('keeps a stable portrait placeholder when no face photo was captured', () => {
    const html = renderToStaticMarkup(<PassSummary title="Visit registered" instructions="Share this pass." pass={pass}
      visitor="Alex Visitor" visitorType="Auditor"><span>Back</span></PassSummary>);
    expect(html).toContain('Auditor');
    expect(html).toContain('No visitor photo captured');
    expect(html).not.toContain('alt="Visitor face"');
    expect(html).toContain('Visitor check-in QR code');
  });
});
