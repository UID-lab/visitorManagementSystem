import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BookingSummary } from './BookingDetails';

describe('group visitor summary', () => {
  it('shows the selected Visitor Type for every additional visitor', () => {
    const html = renderToStaticMarkup(<BookingSummary companions={[
      { fullName: 'Alex One', email: 'one@example.com', visitorType: 'Pilot' },
      { fullName: 'Alex Two', email: 'two@example.com', visitorType: 'Contractor' },
    ]} />);
    expect(html).toContain('Alex One · Pilot');
    expect(html).toContain('Alex Two · Contractor');
  });

  it('uses General for legacy companions without a stored Visitor Type', () => {
    const html = renderToStaticMarkup(<BookingSummary companions={[{ fullName: 'Legacy Visitor' }]} />);
    expect(html).toContain('Legacy Visitor · General');
  });
});
