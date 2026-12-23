import { recordVisitorPass, sendVisitorPass } from '../src/modules/queue/pass-email';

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

describe('group visitor pass recipients', () => {
  it('queues one named QR pass email per person, even when companions share the lead inbox', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ tenantId: 'tenant-1', email: ' lead@example.test ', companions: [
        { email: 'companion@example.test' }, { email: 'LEAD@example.test' },
      ] }])
      .mockResolvedValueOnce([{ personIndex: 1, email: 'companion@example.test ' }, { personIndex: 2, email: 'second@example.test' }])
      .mockResolvedValue([]);
    const queued = await recordVisitorPass({ query } as any, 'visit-1', 'confirmed');
    expect(queued).toBe(true);
    const inserts = query.mock.calls.filter(([sql]: [string]) => String(sql).includes('INSERT INTO notifications'));
    expect(inserts.map(([, params]: [string, unknown[]]) => [params[2], params[4]])).toEqual([
      ['lead@example.test', 0], ['companion@example.test', 1], ['lead@example.test', 2],
    ]);
    expect(inserts.every(([, params]: [string, unknown[]]) => params[3] === 'VISITOR_PASS_confirmed')).toBe(true);
  });

  it('returns false when a visit has no visitor email or companion email', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ tenantId: 'tenant-1', email: null, companions: [] }])
      .mockResolvedValueOnce([]);
    await expect(recordVisitorPass({ query } as any, 'visit-2', 'pending')).resolves.toBe(false);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('returns false when the visit does not exist', async () => {
    const query = jest.fn().mockResolvedValueOnce([]);
    await expect(recordVisitorPass({ query } as any, 'missing', 'pending')).resolves.toBe(false);
    expect(query).toHaveBeenCalledTimes(1);
  });
});
