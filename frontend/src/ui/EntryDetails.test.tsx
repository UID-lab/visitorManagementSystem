import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeclaredGadgets, emptyEntry, entryPayload, EntryDetailsFields } from './EntryDetails';

describe('visitor entry details and directory gadget display', () => {
  it('renders multiple saved gadget photos in visit details', () => {
    const markup = renderToStaticMarkup(<DeclaredGadgets gadgets={[
      { personIndex: 0, name: 'Laptop', serialNumber: 'A-01', picture: 'data:image/png;base64,abcd' },
      { personIndex: 1, name: 'Tool kit', serialNumber: 'A-02' },
    ]} />);
    expect(markup).toContain('01 - Laptop');
    expect(markup).toContain('02 - Tool kit');
    expect(markup).toContain('alt="Photo of Laptop"');
    expect(markup).toContain('Visitor 2');
    expect(markup).toContain('A-01');
  });

  it('sends only meeting and host details from registration forms', () => {
    const details = { ...emptyEntry(), hostEmployeeId: 'EMP-0005', subject: 'Site visit', agenda: 'Inspect the line' };
    expect(entryPayload(details, 'AUDIT')).toEqual({
      hostEmployeeId: 'EMP-0005',
      meeting: { category: 'AUDIT', subject: 'Site visit', agenda: 'Inspect the line', location: undefined },
    });
  });

  it('does not render gadget entry controls in registration details', () => {
    const markup = renderToStaticMarkup(<EntryDetailsFields value={emptyEntry()} onChange={() => undefined} />);
    expect(markup).not.toContain('Add gadget');
    expect(markup).not.toContain('Gadget photo');
    expect(markup).toContain('Meeting subject');
  });
});
