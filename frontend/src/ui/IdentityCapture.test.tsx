import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { IdentityCapture } from './IdentityCapture';

describe('gate gadget capture disclosure', () => {
  it('keeps the optional gadget card collapsed until requested', () => {
    const markup = renderToStaticMarkup(<IdentityCapture id="gate-capture" atGate onChange={() => undefined} />);
    expect(markup).toContain('Add Gadget Photo (Optional)');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).not.toContain('Capture Gadget Photo');
  });

  it('shows a click target for accepted government ID types', () => {
    const markup = renderToStaticMarkup(<IdentityCapture id="walk-in-capture" onChange={() => undefined} />);
    expect(markup).toContain('aria-label="Accepted government ID types"');
    expect(markup).toContain('Government ID');
  });
});
