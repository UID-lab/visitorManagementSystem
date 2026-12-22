import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeclaredGadgets, emptyEntry, entryPayload, EntryDetailsFields } from './EntryDetails';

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

  it('preserves multiple gadget photos in the visit payload', () => {
    const details = { ...emptyEntry(), gadgets: [
      { clientId: 101, name: 'Laptop', serialNumber: 'L-100', picture: 'data:image/jpeg;base64,bGFwdG9w' },
      { clientId: 102, name: 'Tablet', serialNumber: 'T-200', picture: 'data:image/jpeg;base64,dGFibGV0' },
    ] };
    expect(entryPayload(details, 'MEETING').gadgets).toEqual([
      { name: 'Laptop', serialNumber: 'L-100', picture: 'data:image/jpeg;base64,bGFwdG9w' },
      { name: 'Tablet', serialNumber: 'T-200', picture: 'data:image/jpeg;base64,dGFibGV0' },
    ]);
  });

  it('renders add/remove controls and mobile camera photo input for multiple gadgets', () => {
    const markup = renderToStaticMarkup(<EntryDetailsFields value={{
      ...emptyEntry(), gadgets: [{ name: 'Laptop', serialNumber: 'L-100' }, { name: 'Tablet', serialNumber: 'T-200' }],
    }} onChange={() => undefined} />);
    expect(markup).toContain('Add gadget');
    expect(markup).toContain('Remove gadget');
    expect(markup).toContain('capture="environment"');
    expect(markup).toContain('type="file"');
    expect(markup).toContain('Gadget 2 name');
  });
});
