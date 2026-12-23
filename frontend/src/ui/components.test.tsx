import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Field, fieldError, PassSummary, StatusMessage } from './components';

describe('accessible form and status components', () => {
  it('associates a validation message with the labeled input', () => {
    const error = 'Enter a valid phone number';
    const markup = renderToStaticMarkup(
      <Field id="phone" label="Phone" error={error}>
        <input id="phone" {...fieldError('phone', error)} />
      </Field>,
    );

    expect(markup).toContain('<label for="phone">Phone</label>');
    expect(markup).toContain('aria-invalid="true" aria-describedby="phone-error"');
    expect(markup).toContain('id="phone-error" role="alert"');
  });

  it('removes the error relationship when a field is valid', () => {
    const markup = renderToStaticMarkup(
      <Field id="phone" label="Phone">
        <input id="phone" {...fieldError('phone')} />
      </Field>,
    );

    expect(markup).not.toContain('phone-error');
    expect(markup).not.toContain('aria-invalid');
  });

  it('prints the real pass metadata and labels an unapproved pass', () => {
    const markup = renderToStaticMarkup(
      <PassSummary title="Visit registered" instructions="Share the pass" visitor="Test Visitor" pass={{
        qrToken: 'signed-token', hostName: 'Ravi', branchName: 'Bengaluru',
        visit: { status: 'PENDING_APPROVAL', scheduledStart: '2026-12-09T08:00:00Z', scheduledEnd: '2026-12-09T10:00:00Z' },
      }}><span>Done</span></PassSummary>,
    );
    expect(markup).toContain('Pending approval');
    for (const value of ['Test Visitor', 'Ravi', 'Bengaluru', 'Check-in QR code for Test Visitor']) expect(markup).toContain(value);
    for (const value of ['Copy QR token', 'Show QR token', 'signed-token</textarea>']) expect(markup).not.toContain(value);
  });

  it('communicates loading politely and reports failures as alerts', () => {
    expect(renderToStaticMarkup(<StatusMessage kind="loading">Loading</StatusMessage>)).toContain('role="status"');
    expect(renderToStaticMarkup(<StatusMessage kind="error">Unavailable</StatusMessage>)).toContain('role="alert"');
  });
});
