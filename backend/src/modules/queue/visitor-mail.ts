import { reminderRecipients } from '../approvals/pending-step';
import { createMailTransport, replyAddress, verifiedSender } from '../../common/mail/transport';
import { createHash } from 'node:crypto';
import { toBuffer } from 'qrcode';
import { renderEmail } from '../../common/mail/templates';
import type { SendMailOptions } from 'nodemailer';
import type { DataSource } from 'typeorm';

type MailJob = 'invite.send' | 'checkin.notify' | 'checkout.notify' | 'approval.remind';

export function createVisitorMailer(db: DataSource) {
  const transport = createMailTransport();
  const from = verifiedSender();

  async function deliverOnce(eventId: string, email: string, message: SendMailOptions) {
    const receipt = createHash('sha256').update(eventId).update('\0').update(email.trim().toLowerCase()).digest('hex');
    await db.transaction(async em => {
      await em.query('INSERT INTO notification_delivery_receipts (receipt_key) VALUES (?) ON DUPLICATE KEY UPDATE receipt_key=receipt_key', [receipt]);
      const [previous] = await em.query('SELECT accepted_at FROM notification_delivery_receipts WHERE receipt_key=? FOR UPDATE', [receipt]);
      if (previous.accepted_at) return;
      const result = await transport.sendMail({ ...message, to: email, messageId: `<${receipt}@hal-vms>` });
      if (!result.accepted.length) throw new Error('Mail recipient rejected by provider');
      await em.query('UPDATE notification_delivery_receipts SET accepted_at=NOW(6), provider_ref=? WHERE receipt_key=?',
        [result.messageId ?? null, receipt]);
    });
  }

  return async (kind: MailJob, payload: { visitId: string; qrToken?: string; stepId?: string }, eventId: string) => {
    if (kind === 'approval.remind') {
      if (!payload.stepId) return;
      const recipients: { visitId: string; email: string; visitor: string; branch: string }[] =
        await db.query(reminderRecipients, [payload.stepId, payload.visitId]);
      for (const { visitId, email, visitor, branch } of recipients) {
        // A reminder must be built from the exact visit that gate staff re-triggered.
        if (visitId !== payload.visitId) continue;
        await deliverOnce(eventId, email, {
          from,
          subject: 'Hatsoff visitor approval reminder',
          text: `${visitor} is awaiting your approval at ${branch}. Open Visit approvals to review the request.`,
        });
      }
      return;
    }
    const [visit] = await db.query(
      `SELECT v.status, vi.full_name AS visitor, vi.email AS visitorEmail, u.email AS hostEmail, u.full_name AS hostName, b.name AS branch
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
    const content: SendMailOptions = invitation
      ? {
          text: `Your visit to ${visit.branch} is confirmed. The visitor pass QR code is attached. Show it at the gate.`,
          attachments: [{
            filename: 'hatsoff-visitor-pass.png',
            content: await toBuffer(payload.qrToken!, { type: 'png', width: 320, margin: 4, errorCorrectionLevel: 'M' }),
            contentType: 'image/png',
          }],
        }
      : renderEmail({
          title: `Visitor ${action}`,
          badge: action === 'checked in' ? 'Checked in' : 'Checked out',
          greeting: `Hi ${visit.hostName || 'there'},`,
          paragraphs: [`${visit.visitor} has ${action} at ${visit.branch}.`],
          signoff: 'Thank you!',
        });
    await deliverOnce(eventId, to, {
      from, replyTo: invitation ? replyAddress(visit.hostEmail) : undefined,
      subject: invitation ? 'Hatsoff visitor pass' : `Hatsoff visitor ${action}`,
      ...content,
    });
  };
}
