import type { ReactNode } from 'react';

export type AnnouncementFormat = 'bold' | 'italic' | 'link';

export function applyAnnouncementFormat(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  format: AnnouncementFormat,
) {
  const selected = value.slice(selectionStart, selectionEnd);
  const fallback = format === 'link' ? 'link text' : format === 'bold' ? 'bold text' : 'italic text';
  const text = selected || fallback;
  const replacement = format === 'bold' ? `**${text}**`
    : format === 'italic' ? `*${text}*`
      : `[${text}](https://example.com)`;
  const nextValue = value.slice(0, selectionStart) + replacement + value.slice(selectionEnd);
  if (format === 'link') {
    const urlStart = selectionStart + text.length + 3;
    return { value: nextValue, selectionStart: urlStart, selectionEnd: urlStart + 'https://example.com'.length };
  }
  const markerLength = format === 'bold' ? 2 : 1;
  return {
    value: nextValue,
    selectionStart: selectionStart + markerLength,
    selectionEnd: selectionStart + markerLength + text.length,
  };
}

const announcementToken = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g;

export function AnnouncementText({ value }: { value: string }) {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  for (const match of value.matchAll(announcementToken)) {
    const token = match[0];
    const index = match.index ?? 0;
    if (index > lastIndex) parts.push(value.slice(lastIndex, index));
    if (token.startsWith('**')) {
      parts.push(<strong key={index}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*')) {
      parts.push(<em key={index}>{token.slice(1, -1)}</em>);
    } else {
      const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
      parts.push(link
        ? <a key={index} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>
        : token);
    }
    lastIndex = index + token.length;
  }
  if (lastIndex < value.length) parts.push(value.slice(lastIndex));
  return <>{parts}</>;
}
