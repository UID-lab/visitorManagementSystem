import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GadgetCaptureFields } from './GadgetCapture';

describe('optional gate gadget capture', () => {
  it('allows staff to skip gadget capture', () => {
    const markup = renderToStaticMarkup(<GadgetCaptureFields personIndex={0} visitorLabel="A Visitor" value={[]} onChange={() => undefined} />);
    expect(markup).toContain('Optional');
    expect(markup).toContain('Optional · up to 6');
    expect(markup).toContain('Gadgets for A Visitor');
    expect(markup).toContain('No gadgets added');
    expect(markup).toContain('Add gadget');
  });

  it('renders multiple gadget rows with optional camera photo controls', () => {
    const markup = renderToStaticMarkup(<GadgetCaptureFields personIndex={1} visitorLabel="B Visitor" value={[
      { clientId: 1, personIndex: 1, name: 'Laptop', serialNumber: 'L-01' },
      { clientId: 2, personIndex: 1, name: 'Tablet', serialNumber: 'T-02', picture: 'data:image/jpeg;base64,abcd' },
    ]} onChange={() => undefined} />);
    expect(markup).toContain('Gadget 2 name');
    expect(markup).toContain('serial number');
    expect(markup).not.toContain('type="file"');
    expect(markup).toContain('Open camera');
    expect(markup).toContain('Capture the gadget with the camera. Uploads are not accepted.');
    expect(markup).toContain('for="gadget-1-1-name"');
    expect(markup).toContain('id="gadget-1-1-name"');
    expect(markup).toContain('Retake photo');
    expect(markup).toContain('Captured Tablet');
    expect(markup).toContain('Remove gadget');
  });
});
