import { createMailTransport } from '../src/common/mail/transport';
import { createVisitorMailer } from '../src/modules/queue/visitor-mail';

jest.mock('../src/common/mail/transport', () => ({
  createMailTransport: jest.fn(), replyAddress: (a?: string) => a, verifiedSender: () => 'vms@example.test',
}));

function setup(visit: object) {
  const sendMail = jest.fn().mockResolvedValue({ accepted: ['host@example.test'], messageId: 'm1' });
  jest.mocked(createMailTransport).mockReturnValue({ sendMail } as any);
  const em = { query: jest.fn(async (sql: string) => (sql.includes('SELECT accepted_at') ? [{ accepted_at: null }] : [])) };
  const db = { query: jest.fn().mockResolvedValue([visit]), transaction: async (fn: any) => fn(em) };
  return { sendMail, mailer: createVisitorMailer(db as any) };
}
const visit = { status: 'CHECKED_OUT', visitor: 'Stanley', visitorEmail: 'v@example.test', hostEmail: 'host@example.test', hostName: 'Anita', branch: 'Bengaluru' };

describe('check-in / check-out mail', () => {
  it('greets the host by name and omits the visit reference on check-out', async () => {
    const { sendMail, mailer } = setup(visit);
    await mailer('checkout.notify', { visitId: '06dd60e0-e6bc-469d-8942-e6abf17242fe' }, 'evt-1');
    const message = sendMail.mock.calls[0][0];
    expect(message.to).toBe('host@example.test');
    expect(message.text).toBe('Hi Anita,\n\nStanley has checked out at Bengaluru.\n\nThank you!');
    expect(message.html).toContain('Stanley has checked out at Bengaluru.');
    expect(JSON.stringify(message)).not.toContain('06dd60e0');
  });

  it('does not put the internal visit reference in the approval reminder', async () => {
    const { sendMail, mailer } = setup(visit);
    const db = { query: jest.fn().mockResolvedValue([{ visitId: '06dd60e0-e6bc-469d-8942-e6abf17242fe', email: 'approver@example.test', visitor: 'Alex', branch: 'Bengaluru' }]),
      transaction: async (fn: any) => fn({ query: jest.fn(async (sql: string) => (sql.includes('SELECT accepted_at') ? [{ accepted_at: null }] : [])) }) };
    sendMail.mockResolvedValue({ accepted: ['approver@example.test'], messageId: 'm2' });
    await createVisitorMailer(db as any)('approval.remind', { visitId: '06dd60e0-e6bc-469d-8942-e6abf17242fe', stepId: 's1' }, 'evt-3');
    const message = sendMail.mock.calls[0][0];
    expect(message.text).toBe('Alex is awaiting your approval at Bengaluru. Open Visit approvals to review the request.');
    expect(JSON.stringify(message)).not.toMatch(/Visit reference|06dd60e0/);
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining("COALESCE(v.submitted_visitor->>'$.fullName',vi.full_name)"),
      ['s1', '06dd60e0-e6bc-469d-8942-e6abf17242fe']);
    void mailer;
  });

  it('does not send a reminder when the lookup returns a different visit than the gate re-triggered', async () => {
    const sendMail = jest.fn();
    jest.mocked(createMailTransport).mockReturnValue({ sendMail } as any);
    const db = { query: jest.fn().mockResolvedValue([{ visitId: 'another-visit', email: 'approver@example.test', visitor: 'Wrong visitor', branch: 'Bengaluru' }]),
      transaction: async (fn: any) => fn({ query: jest.fn(async (sql: string) => (sql.includes('SELECT accepted_at') ? [{ accepted_at: null }] : [])) }) };
    await createVisitorMailer(db as any)('approval.remind', { visitId: 'retriggered-visit', stepId: 'step-1' }, 'evt-mismatch');
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('attaches the visitor QR pass without exposing the raw token in email text', async () => {
    const { sendMail, mailer } = setup({ ...visit, status: 'APPROVED' });
    const token = 'signed-visitor-pass-secret';
    await mailer('invite.send', { visitId: 'v1', qrToken: token }, 'evt-invite');
    const message = sendMail.mock.calls[0][0];
    expect(message.text).toContain('visitor pass QR code is attached');
    expect(message.text).not.toContain(token);
    expect(message.attachments).toHaveLength(1);
    expect(message.attachments[0].filename).toBe('hatsoff-visitor-pass.png');
    expect(Buffer.isBuffer(message.attachments[0].content)).toBe(true);
    expect(message.attachments[0].content.length).toBeGreaterThan(0);
  });

  it('uses the same layout for check-in', async () => {
    const { sendMail, mailer } = setup({ ...visit, status: 'CHECKED_IN' });
    await mailer('checkin.notify', { visitId: 'v1' }, 'evt-2');
    expect(sendMail.mock.calls[0][0].text).toBe('Hi Anita,\n\nStanley has checked in at Bengaluru.\n\nThank you!');
  });
});
