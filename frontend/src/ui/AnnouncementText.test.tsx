import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AnnouncementText, applyAnnouncementFormat } from './AnnouncementText';

describe('announcement formatting', () => {
  it('wraps the selected text for bold, italic and link actions', () => {
    expect(applyAnnouncementFormat('Welcome guests', 8, 14, 'bold').value)
      .toBe('Welcome **guests**');
    expect(applyAnnouncementFormat('Welcome guests', 8, 14, 'italic').value)
      .toBe('Welcome *guests*');
    expect(applyAnnouncementFormat('Read the guide', 9, 14, 'link').value)
      .toBe('Read the [guide](https://example.com)');
  });

  it('renders only safe announcement formatting', () => {
    const html = renderToStaticMarkup(
      <AnnouncementText value="Welcome **guests**, *please* [read this](https://example.com/guide) <script>alert(1)</script>" />,
    );
    expect(html).toContain('<strong>guests</strong>');
    expect(html).toContain('<em>please</em>');
    expect(html).toContain('<a href="https://example.com/guide" target="_blank" rel="noreferrer">read this</a>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
