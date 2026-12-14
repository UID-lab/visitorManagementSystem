import { reminderRecipients } from '../approvals/pending-step';
import { createTransport } from 'nodemailer';
import type { DataSource } from 'typeorm';

type MailJob = 'invite.send' | 'checkin.notify' | 'checkout.notify' | 'approval.remind';

export function createVisitorMailer(db: DataSource, smtp: string) {
  const transport = createTransport({ url: smtp, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
  const from = process.env.VISITOR_MAIL_FROM || 'visitors@hal.example.com';

  return async (kind: MailJob, payload: { visitId: string; qrToken?: string; stepId?: string }, eventId: string) => {
    if (kind === 'approval.remind') {
      if (!payload.stepId) return;
      const recipients: { email: string; visitor: string; branch: string }[] =
        await db.query(reminderRecipients, [payload.stepId, payload.visitId]);
      for (const { email, visitor, branch } of recipients) {
        await transport.sendMail({
          from, to: email, messageId: `<${eventId}@hal-vms>`,
          subject: 'Hatsoff visitor approval reminder',
          text: `${visitor} is awaiting your approval at ${branch}. Open Visit approvals to review the request.
Visit reference: ${payload.visitId}`,
        });
      }
      return;
    }
    const [visit] = await db.query(
      `SELECT v.status, vi.full_name AS visitor, vi.email AS visitorEmail, u.email AS hostEmail, b.name AS branch
       FROM visits v JOIN visitors vi ON vi.id=v.visitor_id AND vi.tenant_id=v.tenant_id
       JOIN users u ON u.id=v.host_user_id AND u.tenant_id=v.tenant_id
       JOIN branches b ON b.id=v.branch_id AND b.tenant_id=v.tenant_id WHERE v.id=?`, [payload.visitId],
    );
    if (!visit) return;
    const invitation = kind === 'invite.send';
    if (invitation && (!payload.qrToken || ['REJECTED', 'CANCELLED', 'PENDING_APPROVAL'].includes(visit.status))) return;
    const to = invitation ? visit.visitorEmail : visit.hostEmail;
    if (!to) return;
    const action = kind === 'checkin.notify' ? 'checked in' : 'checked out';
    await transport.sendMail({
      from, to, messageId: `<${eventId}@hal-vms>`,
      subject: invitation ? 'Hatsoff visitor pass' : `Hatsoff visitor ${action}`,
      text: invitation
        ? `Your visit to ${visit.branch} is confirmed. Give this pass token to the gate officer:\n\n${payload.qrToken}`
        : `${visit.visitor} has ${action} at ${visit.branch}.\nVisit reference: ${payload.visitId}`,
    });
  };
}
