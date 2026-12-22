import { afterEach, expect, test } from 'bun:test';

import { GIT_ROUTES } from '@visor/shared/git/git';
import fixtures from '@visor/shared/git/git.fixtures.json';

import { gitChat } from '../git/git-chat.fixture';

const ACTION = GIT_ROUTES.action.path;
const PREVIEW = GIT_ROUTES.preview.path;

const [hunk] = fixtures.file.hunks;
const second = { ...hunk, id: 'second', header: '@@ -40,7 +40,7 @@' };
const FILE = { ...fixtures.file, hunks: [hunk, second] };

const { open, close } = gitChat();

afterEach(close);

test('stages one hunk by key and another by click, and discards one only once confirmed', async () => {
  const { press, click, sees, enter, gone, posted, postedAll } = await open({
    [GIT_ROUTES.file.path]: FILE,
    [PREVIEW]: {
      summary: 'Discard a change in index.html',
      lost: ['A change in index.html'],
      details: [],
      undoable: false,
      confirm: 'hunk-token',
      alternatives: [],
    },
  });

  await press('j');
  await press('S', { shift: true });
  await sees('← index.html');
  await sees('@@ -40,7 +40,7 @@');
  await press('s');
  await postedAll(ACTION, 1);
  await press('j');
  await press('x');
  expect(await posted(PREVIEW)).toEqual({
    kind: 'discard',
    selection: { path: 'index.html', hunk: 'second' },
  });
  await sees('A change in index.html');
  await enter();
  await gone('A change in index.html');
  await click('Stage hunk');

  expect(await postedAll(ACTION, 2)).toEqual([
    {
      action: { kind: 'stage', selection: { path: 'index.html', hunk: hunk?.id } },
      override: false,
    },
    {
      action: { kind: 'stage', selection: { path: 'index.html', hunk: 'second' } },
      override: false,
    },
  ]);
});

test('switches to the staged side and back', async () => {
  const { press, sees, postedAll } = await open({
    [GIT_ROUTES.file.path]: FILE,
    [`${GIT_ROUTES.file.path}?key=chat-1&path=index.html&side=staged`]: { ...FILE, hunks: [] },
  });

  await press('j');
  await press('S', { shift: true });
  await sees('a Stage file');
  await press('TAB');
  await sees('Nothing staged in this file.');
  await press('TAB');
  await sees('a Stage file');
  await press('a');

  expect(await postedAll(ACTION, 1)).toEqual([
    { action: { kind: 'stage', selection: { paths: ['index.html'] } }, override: false },
  ]);
});

test('a new file is discarded whole, from its diff too', async () => {
  const { press, click, sees, frame, posted } = await open({
    [GIT_ROUTES.file.path]: FILE,
    '/api/tickets/chat-1/diff': fixtures.compare.answer,
  });

  await click('notes.md');
  await sees('← notes.md');
  await press('S', { shift: true });
  await sees('x Discard file');
  expect(await frame()).not.toContain('Discard hunk');
  await press('x');

  expect(await posted(PREVIEW)).toEqual({ kind: 'discard', selection: { paths: ['notes.md'] } });
});
