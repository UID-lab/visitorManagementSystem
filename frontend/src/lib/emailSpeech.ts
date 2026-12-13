import { z } from 'zod';

export const visitorEmail = z.string().trim().email().max(255);

/** Normalize an email spoken as words, letters or symbols. Return only a complete address. */
export function spokenEmail(parts: string[]): string | undefined {
  const text = parts.join(' ').trim().toLowerCase()
    .replace(/^(?:my |the )?(?:e-?mail(?: address)? is)[: ,]+/, '')
    .replace(/[’‘]/g, "'")
    .replace(/(?<!\S)(?:at\s+(?:the\s+)?(?:rate|sign)|at)(?=\s|$)/g, '@')
    .replace(/(?<!\S)(?:dot|period|full\s+stop)(?=\s|$)/g, '.')
    .replace(/(?<!\S)(?:under\s+score|underscore)(?=\s|$)/g, '_')
    .replace(/(?<!\S)(?:dash|hyphen|minus)(?=\s|$)/g, '-')
    .replace(/(?<!\S)(?:plus(?:\s+sign)?)(?=\s|$)/g, '+')
    .replace(/\s/g, '')
    .replace(/[.,;!?]+$/, '');
  const validated = visitorEmail.safeParse(text);
  return validated.success ? validated.data : undefined;
}
