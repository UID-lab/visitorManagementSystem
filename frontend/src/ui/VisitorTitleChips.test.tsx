import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { VisitorTitleChips, visitorSourceTitle } from './VisitorTitleChips';

describe('visitor directory title chips', () => {
  it('uses the same title treatment for Walk-In and Pre-registered visitors', () => {
    const walkIn = renderToStaticMarkup(
      <VisitorTitleChips source="WALK_IN" visitorType="Contractor" company="Acme" />,
    );
    const preRegistered = renderToStaticMarkup(
      <VisitorTitleChips source="PRE_REG" visitorType="Contractor" company="Acme" />,
    );

    expect(walkIn).toContain('<span class="registry-chip">Walk-in</span>');
    expect(walkIn).toContain('<span class="registry-chip">Contractor</span>');
    expect(walkIn).toContain('<span class="registry-chip">Acme</span>');
    expect(preRegistered).toContain('<span class="registry-chip">Pre-registered</span>');
    expect(preRegistered).toContain('<span class="registry-chip">Contractor</span>');
    expect(preRegistered).toContain('<span class="registry-chip">Acme</span>');
  });

  it('does not invent a registration title when the source is absent', () => {
    expect(visitorSourceTitle()).toBeUndefined();
    expect(renderToStaticMarkup(<VisitorTitleChips visitorType="General" />))
      .toBe('<span class="registry-chip">General</span>');
  });
});
