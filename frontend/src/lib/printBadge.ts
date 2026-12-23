interface BadgeWindow {
  opener: unknown;
  addEventListener: (type: string, listener: () => void, options?: { once?: boolean }) => void;
  focus: () => void;
  print: () => void;
  document: { write: (html: string) => void; close: () => void };
}

interface BadgeFrame {
  style: Record<string, string>;
  srcdoc: string;
  title: string;
  onload: (() => void) | null;
  contentWindow: { focus: () => void; print: () => void } | null;
  remove: () => void;
}

interface BadgeHostWindow {
  open: (url: string, target: string) => BadgeWindow | null;
  document: {
    createElement: (tag: string) => BadgeFrame;
    body: { appendChild: (frame: BadgeFrame) => void };
  };
  setTimeout: (callback: () => void, delay: number) => unknown;
}

/**
 * Print the badge HTML. Desktop/tablet browsers usually allow the popup;
 * phones often block window.open after an async check-in, so fall back to a
 * same-tab print iframe instead of silently doing nothing.
 */
export function openBadgeWindow(html: string, host: BadgeHostWindow = window as unknown as BadgeHostWindow): 'popup' | 'iframe' {
  const popup = host.open('', '_blank');
  if (popup) {
    popup.opener = null;
    popup.addEventListener('load', () => {
      popup.focus();
      popup.print();
    }, { once: true });
    popup.document.write(html);
    popup.document.close();
    return 'popup';
  }

  const frame = host.document.createElement('iframe');
  frame.title = 'Visitor badge print';
  frame.style.position = 'fixed';
  frame.style.inset = '0';
  frame.style.width = '100%';
  frame.style.height = '100%';
  frame.style.border = '0';
  frame.style.visibility = 'hidden';
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    host.setTimeout(() => frame.remove(), 60_000);
  };
  frame.srcdoc = html;
  host.document.body.appendChild(frame);
  return 'iframe';
}
