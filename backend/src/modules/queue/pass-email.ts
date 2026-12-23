import { randomUUID } from 'crypto';
import type { DataSource, EntityManager } from 'typeorm';
import { createMailTransport, replyAddress, verifiedSender } from '../../common/mail/transport';
import { toBuffer } from 'qrcode';
import { signPass } from '../checkin/pass-token';
import { logger } from '../../common/logger';
import { confettiGif, passIconPng } from '../../common/mail/email-assets';

type Stage = 'pending' | 'confirmed' | 'active';
type Transport = ReturnType<typeof createMailTransport>;

export async function recordVisitorPass(db: EntityManager, visitId: string, stage: Stage) {
  const [visit] = await db.query(`SELECT v.tenant_id AS tenantId,
    COALESCE(v.submitted_visitor->>'$.email',vi.email) AS email,v.group_companions AS companions
    FROM visits v JOIN visitors vi ON vi.id=v.visitor_id WHERE v.id=?`, [visitId]);
  if (!visit) return false;
  const companions: { email?: string }[] = typeof visit.companions === 'string' ? JSON.parse(visit.companions) : visit.companions ?? [];
  const companionRows: { personIndex: number; email?: string }[] = await db.query(
    "SELECT person_index AS personIndex, email FROM visit_companions WHERE visit_id=? AND email IS NOT NULL AND TRIM(email)<>'' ORDER BY person_index", [visitId],
  );
  // One pass per person, keyed by personIndex: lead and companions each get
  // their own named QR, even when they share an inbox.
  const recipients = new Map<number, string>();
  const add = (personIndex: number, candidate?: string | null) => {
    if (typeof candidate !== 'string' || !candidate.trim() || recipients.has(personIndex)) return;
    recipients.set(personIndex, candidate.trim().toLowerCase());
  };
  add(0, visit.email);
  companions.forEach((person, index) => add(index + 1, person.email));
  for (const person of companionRows) add(Number(person.personIndex), person.email);
  for (const [personIndex, recipient] of recipients) {
    await db.query(`INSERT INTO notifications (id,tenant_id,channel,recipient,template,payload,visit_id,next_retry_at)
      VALUES (?,?,'EMAIL',?,?,JSON_OBJECT('personIndex',?),?,NOW(6))`,
      [randomUUID(), visit.tenantId, recipient, 'VISITOR_PASS_' + stage, personIndex, visitId]);
  }
  return recipients.size > 0;
}

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (text: string) => text.replace(/[&<>"']/g, letter => escapes[letter]);


/**
 * Mirrors the in-app "Visit registered" pass: a slightly tilted white card with the status pill, QR code
 * and the Visitor / Host / Valid / Doors grid. The paper burst is an animated GIF because email clients
 * do not run scripts; it replays every time the message is opened. Clients that ignore CSS transforms
 * (some Gmail/Outlook builds) show the same card flat, and Outlook desktop shows the GIF's first frame.
 */
function passHtml(o: {
  status: string; pending: boolean; guidance: string; window: string;
  visit: { visitor: string; host: string; branch: string }; cid: string; confettiCid: string; iconCid: string;
}) {
  const label = 'font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#6b7a90;font-weight:bold;padding-top:14px';
  const value = 'font-size:15px;font-weight:bold;color:#142b44;padding-top:3px;line-height:1.3';
  return `<div style="background:#13233a;padding:20px 12px;font-family:Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" style="max-width:560px;margin:0 auto" cellpadding="0" cellspacing="0"><tr><td align="center">
    <img src="cid:${o.confettiCid}" width="560" alt="" style="display:block;width:100%;max-width:560px;height:auto;border:0">
    <h1 style="margin:0;color:#ffffff;font-size:28px">${o.pending ? 'Visit registered' : 'Your visitor pass'}</h1>
    <p style="margin:6px 0 22px;color:#c5d2e3;font-size:15px">${escape(o.guidance)}</p>
    <div style="max-width:340px;margin:0 auto;background:#ffffff;border-radius:18px;padding:18px;text-align:left;transform:rotate(-2deg);-webkit-transform:rotate(-2deg);box-shadow:0 12px 30px rgba(0,0,0,.35)">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td width="44"><img src="cid:${o.iconCid}" width="36" height="36" alt="" style="display:block;border:0"></td>
        <td style="font-size:17px;color:#142b44">Visitor pass</td>
        <td align="right"><span style="background:${o.pending ? '#fff0d3' : '#dff2e7'};color:${o.pending ? '#8a5a00' : '#0f6b3a'};border-radius:12px;padding:4px 10px;font-size:12px;font-weight:bold;white-space:nowrap">${escape(o.status)}</span></td>
      </tr></table>
      <div style="background:#eef1f6;border-radius:14px;padding:16px;margin-top:14px;text-align:center">
        <img src="cid:${o.cid}" width="190" height="190" alt="Visitor gate QR code" style="display:inline-block;background:#ffffff;border:0">
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td width="50%" valign="top" style="${label}">Visitor<div style="${value};text-transform:none;letter-spacing:0">${escape(o.visit.visitor)}</div></td>
        <td width="50%" valign="top" style="${label}">Host<div style="${value};text-transform:none;letter-spacing:0">${escape(o.visit.host)}</div></td>
      </tr><tr>
        <td valign="top" style="${label}">Valid<div style="${value};text-transform:none;letter-spacing:0">${escape(o.window)}</div></td>
        <td valign="top" style="${label}">Doors<div style="${value};text-transform:none;letter-spacing:0">${escape(o.visit.branch)}</div></td>
      </tr></table>
    </div>
  </td></tr></table>
</div>`;
}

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
  const confettiCid = `confetti-${eventId}@hatsoff`;
  const iconCid = `pass-icon-${eventId}@hatsoff`;
  const qr = await toBuffer(qrToken, { type: 'png', width: 320, margin: 4, errorCorrectionLevel: 'M' });
  const result = await transport.sendMail({
    from, to, replyTo: replyAddress(visit.hostEmail), messageId: `<${eventId}@hal-vms>`,
    subject: pending ? 'Hatsoff visitor pass · Pending approval' : stage === 'active' ? 'Hatsoff active visitor pass' : 'Hatsoff visitor pass',
    text: `HATSOFF visitor pass · ${status}\n\n${guidance}\nVisitor: ${visit.visitor}\nHost: ${visit.host}\nValid: ${window}\nDoors: ${visit.branch}\n\nQR image attached. Show it at the gate.`,
    html: passHtml({ status, pending, guidance, visit, window, cid, confettiCid, iconCid }),
    attachments: [
      { filename, content: qr, contentType: 'image/png', cid },
      { filename: 'celebrate.gif', content: confettiGif, contentType: 'image/gif', cid: confettiCid, contentDisposition: 'inline' },
      { filename: 'pass-icon.png', content: passIconPng, contentType: 'image/png', cid: iconCid, contentDisposition: 'inline' },
    ],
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
        const [job] = await em.query(`SELECT id, recipient, template, payload, visit_id AS visitId, attempts FROM notifications
          WHERE status IN ('QUEUED','FAILED') AND template IN ('VISITOR_PASS_pending','VISITOR_PASS_confirmed','VISITOR_PASS_active')
          AND next_retry_at <= NOW(6) ORDER BY next_retry_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`);
        if (!job) return false;
        const payload = typeof job.payload === 'string' ? JSON.parse(job.payload) : job.payload ?? {};
        const personIndex = Number(payload.personIndex ?? 0);
        const [visit] = await em.query(`SELECT v.status, v.scheduled_start AS starts, v.scheduled_end AS ends,
          COALESCE(v.submitted_visitor->>'$.fullName',vi.full_name) AS visitor, u.full_name AS host, u.email AS hostEmail, b.name AS branch,b.timezone
          FROM visits v JOIN visitors vi ON vi.id=v.visitor_id JOIN users u ON u.id=v.host_user_id
          JOIN branches b ON b.id=v.branch_id WHERE v.id=?`, [job.visitId]);
        if (visit && personIndex > 0) {
          const [companion] = await em.query(
            'SELECT full_name AS fullName FROM visit_companions WHERE visit_id=? AND person_index=?', [job.visitId, personIndex]);
          if (companion?.fullName) visit.visitor = companion.fullName;
        }
        const pending = job.template === 'VISITOR_PASS_pending';
        const active = job.template === 'VISITOR_PASS_active';
        const valid = pending ? ['PENDING_APPROVAL'] : active ? ['CHECKED_IN', 'CHECKED_OUT'] : ['INVITED', 'APPROVED', 'CHECKED_IN'];
        if (!visit || new Date(visit.ends).getTime() + (active ? 6 * 3600e3 : 0) <= Date.now() || !valid.includes(visit.status)) {
          await em.query("UPDATE notifications SET status='DEAD',provider_ref='Pass superseded or expired' WHERE id=?", [job.id]);
          logger.info({ event: 'visitor_pass.superseded', notificationId: job.id, visitId: job.visitId, template: job.template }, 'visitor_pass.superseded');
          return true;
        }
        try {
          const message = await sendVisitorPass(transport, from, job.recipient, job.id, visit,
            signPass(job.visitId, new Date(visit.ends), personIndex), pending ? 'pending' : active ? 'active' : 'confirmed');
          await em.query("UPDATE notifications SET status='SENT',sent_at=NOW(6),provider_ref=? WHERE id=?", [message, job.id]);
        } catch (error) {
          const attempts = Number(job.attempts) + 1;
          const dead = attempts >= 5;
          await em.query('UPDATE notifications SET status=?,attempts=?,next_retry_at=TIMESTAMPADD(SECOND,?,NOW(6)) WHERE id=?',
            [dead ? 'DEAD' : 'FAILED', attempts, 30 * 2 ** (attempts - 1), job.id]);
          logger.warn({ notificationId: job.id, attempts }, 'visitor_pass.delivery_failed');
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
