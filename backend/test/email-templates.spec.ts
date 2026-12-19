import { renderEmail } from '../src/common/mail/templates';

describe('shared email template', () => {
  it('renders the check-out message exactly as requested, without a visit reference', () => {
    const { text } = renderEmail({ title: 'Visitor checked out', greeting: 'Hi Anita,', paragraphs: ['Stanley has checked out at Bengaluru.'], signoff: 'Thank you!' });
    expect(text).toBe('Hi Anita,\n\nStanley has checked out at Bengaluru.\n\nThank you!');
    expect(text).not.toMatch(/reference/i);
  });

  it('renders the password reset message with the link on its own line', () => {
    const { text } = renderEmail({
      title: 'Set a new password', greeting: 'Hi Priya,', paragraphs: ['Open this one-time link within 15 minutes:'],
      action: { label: 'Set new password', url: 'https://hatsoff.example.test/set-password#abc' },
    });
    expect(text).toBe('Hi Priya,\n\nOpen this one-time link within 15 minutes:\n\nhttps://hatsoff.example.test/set-password#abc\n\nThank you');
  });

  it('renders the welcome message with the greeting line first', () => {
    const { text } = renderEmail({
      title: 'Welcome to HATSOFF', salutation: 'Greeting from HATSOFF Team,', greeting: 'Hi Priya,',
      paragraphs: ['Your HATSOFF Visitor Management account (priya@example.test) is ready.'],
      action: { label: 'Set your password', url: 'https://hatsoff.example.test/set-password#abc' },
    });
    expect(text).toBe('Greeting from HATSOFF Team,\n\nHi Priya,\n\nYour HATSOFF Visitor Management account (priya@example.test) is ready.\n\nhttps://hatsoff.example.test/set-password#abc\n\nThank you');
  });

  it('uses the visitor pass card styling and escapes user supplied text in HTML', () => {
    const { html } = renderEmail({ title: 'Visitor checked in', badge: 'Checked in', greeting: 'Hi <b>Host</b>,', paragraphs: ['"A" & B'] });
    expect(html).toContain('background:#eaf0f7');
    expect(html).toContain('border-radius:18px');
    expect(html).toContain('Hi &lt;b&gt;Host&lt;/b&gt;,');
    expect(html).toContain('&quot;A&quot; &amp; B');
    expect(html).not.toContain('<b>Host</b>');
  });
});
