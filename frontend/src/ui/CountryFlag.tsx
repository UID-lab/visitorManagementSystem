/// <reference types="vite/client" />
const flags = import.meta.glob<string>('/node_modules/flag-icons/flags/4x3/*.svg', {
  eager: true, exhaustive: true, import: 'default', query: '?url&no-inline',
});

const territoryFiles: Record<string, string> = { AC: 'sh-ac', TA: 'sh-ta' };

export function CountryFlag({ country }: { country: string }) {
  const filename = territoryFiles[country] ?? country.toLowerCase();
  const src = flags[`/node_modules/flag-icons/flags/4x3/${filename}.svg`];
  return src ? <img className="visitor-country-flag" src={src} width={20} height={15} alt="" decoding="async" /> : null;
}
