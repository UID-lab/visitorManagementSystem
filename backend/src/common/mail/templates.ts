/**
 * Shared HATSOFF email layout. The visual style (page background, white card, rounded corners,
 * heading, status badge) intentionally mirrors the visitor pass email in queue/pass-email.ts so
 * every message a visitor or employee receives looks like it comes from the same product.
 */
const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, letter => escapes[letter]);

export type EmailContent = {
  /** Card heading, e.g. "Visitor checked out". */
  title: string;
  /** Optional small coloured pill under the heading. */
  badge?: string;
  /** Optional line above the greeting, e.g. "Greeting from HATSOFF Team,". */
  salutation?: string;
  /** First line of the body, e.g. "Hi Priya,". */
  greeting: string;
  /** Plain-text paragraphs shown in order. */
  paragraphs: string[];
  /** Optional call-to-action. The full URL is always shown as text too. */
  action?: { label: string; url: string };
  /** Defaults to "Thank you". */
  signoff?: string;
};

export function renderEmail(content: EmailContent): { text: string; html: string } {
  const signoff = content.signoff ?? 'Thank you';
  const text = [
    content.salutation, content.greeting, ...content.paragraphs, content.action?.url, signoff,
  ].filter((part): part is string => Boolean(part)).join('\n\n');

  const url = content.action ? escapeHtml(content.action.url) : '';
  const html = `<main style="background:#eaf0f7;padding:24px;font:16px Arial,sans-serif;color:#142b44">
  <div style="max-width:400px;margin:auto;background:white;border:1px solid #d9e5f3;border-radius:18px;padding:22px">
    <h1 style="font-size:22px;margin:0 0 12px">${escapeHtml(content.title)}</h1>
    ${content.badge ? `<strong style="background:#dff2e7;border-radius:12px;padding:5px 10px">${escapeHtml(content.badge)}</strong>` : ''}
    ${content.salutation ? `<p>${escapeHtml(content.salutation)}</p>` : ''}
    <p>${escapeHtml(content.greeting)}</p>
    ${content.paragraphs.map(paragraph => `<p>${escapeHtml(paragraph)}</p>`).join('\n    ')}
    ${content.action ? `<p style="text-align:center;background:#eff3f8;border-radius:12px;padding:12px">
      <a href="${url}" style="display:inline-block;background:#142b44;color:#ffffff;text-decoration:none;border-radius:10px;padding:10px 18px">${escapeHtml(content.action.label)}</a></p>
    <p style="font-size:13px;color:#4a6078">If the button does not work, copy this link into your browser:<br>
      <code style="word-break:break-all">${url}</code></p>` : ''}
    <p>${escapeHtml(signoff)}</p>
  </div>
</main>`;
  return { text, html };
}
