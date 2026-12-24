import { describe, expect, it, vi } from 'vitest';
import { openBadgeWindow } from './printBadge';

describe('Print Badge window handling', () => {
  it('prints from a popup when the browser allows it', () => {
    const listeners: Record<string, () => void> = {};
    const popup = {
      opener: {} as unknown,
      addEventListener: vi.fn((type: string, listener: () => void) => { listeners[type] = listener; }),
      focus: vi.fn(),
      print: vi.fn(),
      document: { write: vi.fn(), close: vi.fn() },
    };
    const host = {
      open: vi.fn(() => popup),
      document: { createElement: vi.fn(), body: { appendChild: vi.fn() } },
      setTimeout: vi.fn(),
    };

    expect(openBadgeWindow('<html>badge</html>', host as never)).toBe('popup');
    expect(popup.opener).toBeNull();
    expect(popup.document.write).toHaveBeenCalledWith('<html>badge</html>');
    listeners.load();
    expect(popup.focus).toHaveBeenCalled();
    expect(popup.print).toHaveBeenCalled();
  });

  it('falls back to a same-tab print iframe when a phone blocks the popup', () => {
    const frame = {
      style: {} as Record<string, string>,
      srcdoc: '',
      title: '',
      onload: null as (() => void) | null,
      contentWindow: { focus: vi.fn(), print: vi.fn() },
      remove: vi.fn(),
    };
    const appendChild = vi.fn();
    const host = {
      open: vi.fn(() => null),
      document: { createElement: vi.fn(() => frame), body: { appendChild } },
      setTimeout: vi.fn(),
    };

    expect(openBadgeWindow('<html>badge</html>', host as never)).toBe('iframe');
    expect(frame.srcdoc).toBe('<html>badge</html>');
    expect(appendChild).toHaveBeenCalledWith(frame);
    frame.onload?.();
    expect(frame.contentWindow.focus).toHaveBeenCalled();
    expect(frame.contentWindow.print).toHaveBeenCalled();
  });
});
