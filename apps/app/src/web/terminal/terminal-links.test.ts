import { afterAll, afterEach, expect, mock, test } from 'bun:test';

import { LinkDetector, OSC8LinkProvider, UrlRegexProvider } from 'ghostty-web';

import { openWebLinksOnly } from './terminal-links';

type Hyperlink = { from: number; to: number; uri: string };

// One row of the terminal: its text, and the cells an OSC 8 sequence made a hyperlink.
const screen = (text: string, hyperlinks: Hyperlink[] = []) => {
  const id = (x: number) => hyperlinks.findIndex((link) => x >= link.from && x <= link.to) + 1;

  const line = {
    length: text.length,
    getCell: (x: number) =>
      x < text.length
        ? { getCodepoint: () => text.codePointAt(x) ?? 0, getHyperlinkId: () => id(x) }
        : undefined,
  };

  return {
    buffer: { active: { length: 1, getLine: (y: number) => (y === 0 ? line : undefined) } },
    wasmTerm: { getHyperlinkUri: (n: number) => hyperlinks[n - 1]?.uri ?? null },
  };
};

// The row as ghostty-web's `open` leaves the terminal, with its default link providers, and the
// detector there once the app has swapped it.
const shown = (text: string, hyperlinks: Hyperlink[] = []) => {
  const terminal = screen(text, hyperlinks);
  const defaults = new LinkDetector(terminal);

  defaults.registerProvider(new OSC8LinkProvider(terminal));
  defaults.registerProvider(new UrlRegexProvider(terminal));

  const opened = { ...terminal, linkDetector: defaults };

  openWebLinksOnly(opened);

  return { defaults, links: opened.linkDetector };
};

const opened = mock((..._args: unknown[]) => null);

const click = { ctrlKey: false, metaKey: true } as MouseEvent;

// Bun has no window; the links open through window.open, as in the app.
Object.assign(globalThis, { window: { open: opened } });

afterEach(() => opened.mockClear());
afterAll(() => Reflect.deleteProperty(globalThis, 'window'));

test('a printed web link opens in a new tab, and other schemes are no links at all', async () => {
  const text = 'see ssh://run.example/x or https://example.com/a or file:///etc/hosts';
  const { defaults, links } = shown(text);

  // ghostty-web's own would open it.
  expect(await defaults.getLinkAt(text.indexOf('ssh:'), 0)).toBeDefined();
  expect(await links.getLinkAt(text.indexOf('ssh:'), 0)).toBeUndefined();
  expect(await links.getLinkAt(text.indexOf('file:'), 0)).toBeUndefined();

  const web = await links.getLinkAt(text.indexOf('https') + 3, 0);

  web?.activate({ ctrlKey: false, metaKey: false } as MouseEvent);
  expect(opened).not.toHaveBeenCalled();
  web?.activate(click);
  expect(opened.mock.calls).toEqual([['https://example.com/a', '_blank', 'noopener,noreferrer']]);
});

test('an OSC 8 hyperlink opens only when it points at the web, whatever its text says', async () => {
  const text = 'docs here and docs there';

  const { links } = shown(text, [
    { from: 0, to: 8, uri: 'vscode://file/etc/passwd' },
    { from: 14, to: 23, uri: 'https://visor.example/docs' },
  ]);

  expect(await links.getLinkAt(2, 0)).toBeUndefined();

  const web = await links.getLinkAt(16, 0);

  web?.activate(click);
  expect(opened.mock.calls).toEqual([
    ['https://visor.example/docs', '_blank', 'noopener,noreferrer'],
  ]);
});

test('a ghostty-web without the detector it swaps stops the terminal rather than keep its links', () => {
  expect(() => openWebLinksOnly(screen('text'))).toThrow('ghostty-web changed');
});
