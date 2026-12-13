export type SpeechSegment = ArrayLike<{ transcript: string }> & { isFinal?: boolean };

/** Keep the browser's preferred transcription when it passes the active field's validation. */
export function bestTranscript(segments: SpeechSegment[], normalize: (parts: string[]) => string,
  accepts: (value: string) => boolean) {
  const preferred = segments.map(segment => segment[0]?.transcript ?? '');
  const raw = preferred.join(' ').trim();
  const value = normalize(preferred);
  if (accepts(value)) return { raw, value };

  // Try alternatives for the entire field. Limit the search as results can contain many segments.
  const limit = 24;
  let candidates = [{ parts: [] as string[], rank: 0 }];
  for (const segment of segments) {
    const options = [...new Set(Array.from(segment, choice => choice.transcript))];
    candidates = candidates.flatMap(candidate => options.map((text, index) => ({
      parts: [...candidate.parts, text], rank: candidate.rank + index,
    }))).sort((a, b) => a.rank - b.rank).slice(0, limit);
  }
  const alternative = candidates.slice(1).map(candidate => normalize(candidate.parts)).find(accepts);
  return { raw, value: alternative ?? '' };
}
