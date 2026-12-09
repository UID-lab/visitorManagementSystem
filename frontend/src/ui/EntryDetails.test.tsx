import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeclaredGadgets, emptyEntry, entryPayload } from './EntryDetails';

describe('declared visitor equipment', () => {
  it('numbers gadgets and labels the attached photo', () => {
    const markup = renderToStaticMarkup(<DeclaredGadgets gadgets={[
      { name: 'Laptop', serialNumber: 'A-01', picture: 'data:image/png;base64,abcd' },
      { name: 'Tool kit', serialNumber: 'A-02' },
    ]} />);
    expect(markup).toContain('01 - Laptop');
    expect(markup).toContain('02 - Tool kit');
    expect(markup).toContain('alt="Photo of Laptop"');
    expect(markup).toContain('A-01');
  });

  it('sends the host code and structured agenda with the gadget list', () => {
    const details = { ...emptyEntry(), hostEmployeeId: 'EMP-0005', subject: 'Site visit', agenda: 'Inspect the line' };
    expect(entryPayload(details, 'AUDIT')).toEqual({
      hostEmployeeId: 'EMP-0005',
      meeting: { category: 'AUDIT', subject: 'Site visit', agenda: 'Inspect the line', location: undefined },
      gadgets: [],
    });
  });
});
