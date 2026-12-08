import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Field, fieldError, StatusMessage } from './components';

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

  it('communicates loading politely and reports failures as alerts', () => {
    expect(renderToStaticMarkup(<StatusMessage kind="loading">Loading</StatusMessage>)).toContain('role="status"');
    expect(renderToStaticMarkup(<StatusMessage kind="error">Unavailable</StatusMessage>)).toContain('role="alert"');
  });
});
