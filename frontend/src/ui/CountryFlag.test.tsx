import { renderToStaticMarkup } from 'react-dom/server';
import { getCountries } from 'libphonenumber-js';
import { expect, it } from 'vitest';
import { CountryFlag } from './CountryFlag';

it('has a decorative flag asset for each supported calling region', () => {
  for (const country of getCountries()) {
    const markup = renderToStaticMarkup(<CountryFlag country={country} />);
    expect(markup, country).toContain('class="visitor-country-flag"');
    expect(markup, country).toContain('alt=""');
  }
});
