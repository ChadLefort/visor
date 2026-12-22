import { expect, test } from 'bun:test';

import { chatLayout } from './layout';

const panels = { focused: false, pane: 'composer', fresh: false } as const;

test('opens each panel on its own once the window is wide enough', () => {
  const at = (width: number) => {
    const { sidebar, details } = chatLayout({ width, height: 40 }, panels);

    return { sidebar, details };
  };

  expect(at(90)).toEqual({ sidebar: 'hidden', details: 'hidden' });
  expect(at(110)).toEqual({ sidebar: 'hidden', details: 'beside' });
  expect(at(160)).toEqual({ sidebar: 'beside', details: 'beside' });
});

test('floats a panel that does not fit, only while it is in use', () => {
  const narrow = { width: 80, height: 40 };

  expect(chatLayout(narrow, { ...panels, details: true, pane: 'details' }).details).toBe('over');
  expect(chatLayout(narrow, { ...panels, details: true }).details).toBe('hidden');

  expect(chatLayout(narrow, { ...panels, details: true, pane: 'details' }).columnWidth).toBe(
    chatLayout(narrow, panels).columnWidth,
  );
});

test('leaves both panels out of a focused conversation, even ones asked for', () => {
  const { sidebar, details } = chatLayout(
    { width: 200, height: 40 },
    { ...panels, sidebar: true, details: true, focused: true },
  );

  expect([sidebar, details]).toEqual(['hidden', 'hidden']);
});
