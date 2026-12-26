import { afterAll, afterEach, expect, mock, test } from 'bun:test';

import { openWebLink } from './terminal-links';

const opened = mock((..._args: unknown[]) => null);

Object.assign(globalThis, { window: { open: opened } });

afterEach(() => opened.mockClear());
afterAll(() => Reflect.deleteProperty(globalThis, 'window'));

test('a web link opens in a new tab', () => {
  openWebLink('https://example.com/a');
  expect(opened.mock.calls).toEqual([['https://example.com/a', '_blank', 'noopener,noreferrer']]);
});

test.each([
  'ssh://run.example/x',
  'mailto:owner@example.com',
  'file:///etc/hosts',
  'vscode://file/etc/passwd',
])('%s opens nothing', (link) => {
  openWebLink(link);
  expect(opened).not.toHaveBeenCalled();
});
