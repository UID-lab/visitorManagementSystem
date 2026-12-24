import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { IdentityCapture } from './IdentityCapture';

describe('gate identity capture', () => {
  it('keeps gadget entry out of the face and government ID capture cards', () => {
    const markup = renderToStaticMarkup(<IdentityCapture id="gate-capture" atGate onChange={() => undefined} />);
    expect(markup).toContain('Capture Image');
    expect(markup).toContain('Capture Govt ID');
    expect(markup).not.toContain('Add Gadget Photo');
    expect(markup).not.toContain('Capture Gadget Photo');
  });

  it('shows a click target for accepted government ID types', () => {
    const markup = renderToStaticMarkup(<IdentityCapture id="walk-in-capture" onChange={() => undefined} />);
    expect(markup).toContain('aria-label="Accepted government ID types"');
    expect(markup).toContain('Government ID');
  });
});
