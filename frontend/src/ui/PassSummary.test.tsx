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
    expect(html).toContain('alt="Face of Alex Visitor"');
    expect(html).toContain(facePhoto);
    expect(html).toContain('Check-in QR code for Alex Visitor');
    expect(html).not.toContain('pass-icon');
    expect(html).toContain('Print pass');
  });

  it('leaves the portrait area empty when no face photo was captured', () => {
    const html = renderToStaticMarkup(<PassSummary title="Visit registered" instructions="Share this pass." pass={pass}
      visitor="Alex Visitor" visitorType="Auditor"><span>Back</span></PassSummary>);
    expect(html).toContain('Auditor');
    expect(html).not.toContain('alt="Face of Alex Visitor"');
    expect(html).toContain('Check-in QR code for Alex Visitor');
  });
});

describe('per-person visitor passes', () => {
  it('renders a separate named card for lead and companion', () => {
    const pass: CreatedPass = {
      qrToken: 'v2|visit|0|123|lead',
      passes: [
        { personIndex: 0, name: 'Lead Visitor', visitorType: 'Auditor', qrToken: 'v2|visit|0|123|lead' },
        { personIndex: 1, name: 'Companion One', visitorType: 'Pilot', qrToken: 'v2|visit|1|123|companion' },
      ],
      hostName: 'Host', branchName: 'Bengaluru',
      visit: { status: 'APPROVED', scheduledStart: '2026-12-24T04:30:00Z', scheduledEnd: '2026-12-24T06:30:00Z' },
    };
    const html = renderToStaticMarkup(
      <PassSummary title="Walk-in registered" instructions="Share" pass={pass} visitor="Lead Visitor">
        <button type="button">Done</button>
      </PassSummary>,
    );
    expect(html).toContain('Visitor pass for Lead Visitor');
    expect(html).toContain('Visitor pass for Companion One');
    expect(html).toContain('Pilot');
    expect(html.match(/class="visitor-pass"/g)).toHaveLength(2);
  });
});
