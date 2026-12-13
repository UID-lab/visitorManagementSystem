/// <reference lib="es2021.intl" />
import { useEffect, useRef } from 'react';
import { getCountries, getCountryCallingCode, isSupportedCountry, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { CountryFlag } from './CountryFlag';
import { WorkspaceSelect } from './Controls';
import { Field, fieldError } from './components';

const countries = getCountries();
const names = new Intl.DisplayNames(['en'], { type: 'region' });
export const nationalityName = (key: string) => key && names.of(key);
const foreignCountries = countries.filter(country => country !== 'IN')
  .map(value => ({ value, label: `${nationalityName(value)} · +${getCountryCallingCode(value)}` }))
  .sort((a, b) => a.label.localeCompare(b.label));

export function toVisitorPhone(input: string, nationality: string, requireValid = false) {
  if (!isSupportedCountry(nationality) || !/^[+0-9().\s-]+$/.test(input)) return undefined;
  const country = nationality as CountryCode;
  const parsed = parsePhoneNumberFromString(input, country);
  if (!parsed?.isPossible() || parsed.countryCallingCode !== getCountryCallingCode(country) || (requireValid && !parsed.isValid())) return undefined;
  return parsed.number;
}

export function VisitorPhoneFields({ id, nationality, phone, setNationality, setPhone, optional, error }: {
  id: string; nationality: string; phone: string; setNationality: (value: string) => void;
  setPhone: (value: string) => void; optional?: boolean; error?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const indian = nationality === 'IN';
  const prefix = isSupportedCountry(nationality) ? `+${getCountryCallingCode(nationality as CountryCode)}` : '';
  useEffect(() => {
    if (!optional) return;
    const message = !nationality ? 'Choose a country' :
      phone.trim() && !toVisitorPhone(phone, nationality) ? 'Enter a valid phone number for this calling code' : '';
    inputRef.current?.setCustomValidity(message);
  }, [nationality, optional, phone]);
  const changeCountry = (value: string) => {
    setNationality(value);
    setPhone('');
  };

  return <>
    <div className="nationality-controls">
      <div className="booking-segments" role="group" aria-label="Visitor nationality">
        <button type="button" aria-pressed={indian} onClick={() => { if (!indian) changeCountry('IN'); }}>Indian National</button>
        <button type="button" aria-pressed={!indian} onClick={() => { if (indian) changeCountry(''); }}>Foreign National</button>
      </div>
      {!indian && <Field id={`${id}-country`} label="Country / Nationality">
        <WorkspaceSelect id={`${id}-country`} searchable value={nationality} options={foreignCountries} onChange={changeCountry}
          renderLabel={option => <span className="visitor-country-option"><CountryFlag country={option.value} />{option.label}</span>} />
      </Field>}
    </div>
    <Field id={id} label={optional ? 'Phone (optional)' : indian ? 'Phone (+91)' : 'Phone number'} error={error}>
      <div className="phone-with-prefix">
        <span aria-label="Calling code"><CountryFlag country={nationality} />{prefix || '—'}</span>
        <input id={id} ref={inputRef} type="tel" inputMode="tel" autoComplete="tel-national" maxLength={25}
          placeholder={indian ? '98765 43210' : 'National phone number'} value={phone} onChange={event => setPhone(event.target.value)}
          {...fieldError(id, error)} />
      </div>
    </Field>
  </>;
}
