import { sendVisitorPass } from '../src/modules/queue/pass-email';

jest.mock('../src/modules/checkin/pass-token', () => ({ signPass: () => 'signed' }));

const visit = { visitor: 'Arjun <b>', host: 'Gilbert', branch: 'Bengaluru', timezone: 'Asia/Kolkata',
  starts: new Date('2026-12-18T04:30:00Z'), ends: new Date('2026-12-18T14:30:00Z') };

describe('visitor pass email', () => {
  it('renders the pass card with every detail, the QR and the paper-burst animation', async () => {
    const sendMail = jest.fn().mockResolvedValue({ accepted: ['v@example.test'], messageId: 'm' });
    await sendVisitorPass({ sendMail } as any, 'vms@example.test', 'v@example.test', 'evt', visit as any, 'token-123', 'confirmed');
    const { html, attachments } = sendMail.mock.calls[0][0];
    expect(html).toContain('Visitor pass');
    expect(html).toContain('>Approved<');
    for (const label of ['Visitor', 'Host', 'Valid', 'Doors']) expect(html).toContain(label);
    expect(html).toContain('Arjun &lt;b&gt;');
    expect(html).toContain('rotate(-2deg)');
    expect(html).not.toContain('token-123');
    expect(html).not.toContain('show this token');
    expect(sendMail.mock.calls[0][0].text).not.toContain('token-123');
    const types = attachments.map((a: any) => a.contentType);
    expect(types).toEqual(['image/png', 'image/gif', 'image/png']);
    for (const a of attachments) expect(html).toContain(`cid:${a.cid}`);
    expect(attachments[1].content.subarray(0, 6).toString()).toBe('GIF89a');
  });
});
