import { randomUUID } from 'crypto';
import type { DataSource, EntityManager } from 'typeorm';
import { createMailTransport, replyAddress, verifiedSender } from '../../common/mail/transport';
import { toBuffer } from 'qrcode';
import { signPass } from '../checkin/pass-token';
import { logger } from '../../common/logger';

type Stage = 'pending' | 'confirmed' | 'active';
type Transport = ReturnType<typeof createMailTransport>;

export async function recordVisitorPass(db: EntityManager, visitId: string, stage: Stage) {
  const [visit] = await db.query(`SELECT v.tenant_id AS tenantId,
    COALESCE(v.submitted_visitor->>'$.email',vi.email) AS email,v.group_companions AS companions
    FROM visits v JOIN visitors vi ON vi.id=v.visitor_id WHERE v.id=?`, [visitId]);
  const companions: { email?: string }[] = typeof visit.companions === 'string' ? JSON.parse(visit.companions) : visit.companions ?? [];
  const recipients = new Set([visit.email, ...companions.map(person => person.email)].filter(Boolean).map(email => email.toLowerCase()));
  for (const recipient of recipients) {
    await db.query(`INSERT INTO notifications (id,tenant_id,channel,recipient,template,payload,visit_id,next_retry_at)
      VALUES (?,?,'EMAIL',?,?,JSON_OBJECT(),?,NOW(6))`, [randomUUID(), visit.tenantId, recipient, 'VISITOR_PASS_' + stage, visitId]);
  }
  return recipients.size > 0;
}

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (text: string) => text.replace(/[&<>"']/g, letter => escapes[letter]);

export async function sendVisitorPass(transport: Transport, from: string, to: string, eventId: string, visit: {
  visitor: string; host: string; hostEmail?: string; branch: string; timezone: string; starts: Date; ends: Date;
}, qrToken: string, stage: Stage) {
  const dates = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: visit.timezone || 'Asia/Kolkata' });
  const window = `${dates.format(new Date(visit.starts))} – ${dates.format(new Date(visit.ends))}`;
  const pending = stage === 'pending';
  const status = pending ? 'Pending approval' : stage === 'active' ? 'Gate verified · Checked in' : 'Approved';
  const guidance = pending ? 'Keep this pass. Gate entry requires approval.' : stage === 'active' ? 'Keep this active pass while you are on site.' : 'Show this QR code at the gate.';
  const filename = 'hatsoff-visitor-pass.png';
  const cid = `visitor-pass-${eventId}@hatsoff`;
  const qr = await toBuffer(qrToken, { type: 'png', width: 320, margin: 4, errorCorrectionLevel: 'M' });
  const result = await transport.sendMail({
    from, to, replyTo: replyAddress(visit.hostEmail), messageId: `<${eventId}@hal-vms>`,
    subject: pending ? 'Hatsoff visitor pass · Pending approval' : stage === 'active' ? 'Hatsoff active visitor pass' : 'Hatsoff visitor pass',
    text: `HATSOFF visitor pass · ${status}\n\n${guidance}\nVisitor: ${visit.visitor}\nHost: ${visit.host}\nValid: ${window}\nDoors: ${visit.branch}\n\nQR image attached. If the QR cannot be scanned, show this token at the gate:\n${qrToken}`,
    html: `<main style="background:#eaf0f7;padding:24px;font:16px Arial,sans-serif;color:#142b44">
      <div style="max-width:400px;margin:auto;background:white;border:1px solid #d9e5f3;border-radius:18px;padding:22px">
      <h1 style="font-size:22px;margin:0 0 12px">HATSOFF visitor pass</h1>
      <strong style="background:${pending ? '#fff0d3' : '#dff2e7'};border-radius:12px;padding:5px 10px">${status}</strong>
      <p>${guidance}</p>
      <p style="text-align:center;background:#eff3f8;border-radius:12px;padding:12px">
      <img width="260" height="260" alt="Visitor gate QR code" src="cid:${cid}"></p>
      <dl><dt>Visitor</dt><dd>${escape(visit.visitor)}</dd><dt>Host</dt><dd>${escape(visit.host)}</dd>
      <dt>Valid</dt><dd>${escape(window)}</dd><dt>Doors</dt><dd>${escape(visit.branch)}</dd></dl>
      <p>The QR image is attached. If it cannot be scanned, show this token at the gate.</p>
      <code style="word-break:break-all">${escape(qrToken)}</code></div></main>`,
    attachments: [{ filename, content: qr, contentType: 'image/png', cid }],
  });
  if (!result.accepted.length) throw new Error('Visitor pass recipient was rejected by the mail provider');
  return result.messageId;
}

export async function runVisitorPassDelivery(db: DataSource, signal?: AbortSignal) {
  const transport = createMailTransport();
  const from = verifiedSender();
  while (!signal?.aborted) {
    let worked = false;
    try {
      worked = await db.transaction(async em => {
        const [job] = await em.query(`SELECT id, recipient, template, visit_id AS visitId, attempts FROM notifications
          WHERE status IN ('QUEUED','FAILED') AND template IN ('VISITOR_PASS_pending','VISITOR_PASS_confirmed','VISITOR_PASS_active')
          AND next_retry_at <= NOW(6) ORDER BY next_retry_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`);
        if (!job) return false;
        const [visit] = await em.query(`SELECT v.status, v.scheduled_start AS starts, v.scheduled_end AS ends,
          COALESCE(v.submitted_visitor->>'$.fullName',vi.full_name) AS visitor, u.full_name AS host, u.email AS hostEmail, b.name AS branch,b.timezone
          FROM visits v JOIN visitors vi ON vi.id=v.visitor_id JOIN users u ON u.id=v.host_user_id
          JOIN branches b ON b.id=v.branch_id WHERE v.id=?`, [job.visitId]);
        const pending = job.template === 'VISITOR_PASS_pending';
        const active = job.template === 'VISITOR_PASS_active';
        const valid = pending ? ['PENDING_APPROVAL'] : active ? ['CHECKED_IN', 'CHECKED_OUT'] : ['INVITED', 'APPROVED', 'CHECKED_IN'];
        if (!visit || new Date(visit.ends).getTime() + (active ? 6 * 3600e3 : 0) <= Date.now() || !valid.includes(visit.status)) {
          await em.query("UPDATE notifications SET status='DEAD',provider_ref='Pass superseded or expired' WHERE id=?", [job.id]);
          // Expected outcome (the visit moved on), so informational rather than an error.
          logger.info({ event: 'visitor_pass.superseded', notificationId: job.id, visitId: job.visitId, template: job.template }, 'visitor_pass.superseded');
          return true;
        }
        try {
          const message = await sendVisitorPass(transport, from, job.recipient, job.id, visit,
            signPass(job.visitId, new Date(visit.ends)), pending ? 'pending' : active ? 'active' : 'confirmed');
          await em.query("UPDATE notifications SET status='SENT',sent_at=NOW(6),provider_ref=? WHERE id=?", [message, job.id]);
        } catch (error) {
          const attempts = Number(job.attempts) + 1;
          const dead = attempts >= 5;
          await em.query('UPDATE notifications SET status=?,attempts=?,next_retry_at=TIMESTAMPADD(SECOND,?,NOW(6)) WHERE id=?',
            [dead ? 'DEAD' : 'FAILED', attempts, 30 * 2 ** (attempts - 1), job.id]);
          logger.warn({ notificationId: job.id, attempts }, 'visitor_pass.delivery_failed');
          // A DEAD pass will never be retried automatically: surface it loudly so an operator can alarm on it.
          if (dead) {
            const code = (error as { code?: string })?.code;
            logger.error({
              event: 'visitor_pass.dead', notificationId: job.id, visitId: job.visitId, template: job.template, attempts,
              code: typeof code === 'string' && /^[A-Za-z0-9_]+$/.test(code) ? code : 'DELIVERY_FAILURE',
            }, 'visitor_pass.delivery_dead');
          }
        }
        return true;
      });
    } catch {
      logger.error('visitor_pass.delivery_poll_failed');
    }
    if (!worked) await new Promise(resolve => setTimeout(resolve, 1500));
  }
}
