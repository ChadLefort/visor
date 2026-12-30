/** @vitest-environment happy-dom */
import { beforeEach, expect, mock, spyOn, test } from 'bun:test';

import { restoreAfterTest } from '@visor/testing/render.fixture';

import { openEditor } from '../file-editor/session.fixture';
import { addSelectionToMessage, startComment } from './file-comments';
import { markSent, pendingSnippets } from './snippets';

beforeEach(() => {
  const fetching = spyOn(globalThis, 'fetch').mockImplementation((async () =>
    Response.json({ ok: true })) as unknown as typeof fetch);

  restoreAfterTest(() => fetching.mockRestore());
});

test('inside a native app, lines for the next message go to the app and not into the page', () => {
  const attach = mock();

  const session = openEditor('/native', 'notes.txt', 'one\ntwo\n', {
    attach,
    sheets: { compose: () => {}, open: () => {} },
    show: () => {},
  });

  addSelectionToMessage(session);

  expect(attach.mock.calls).toEqual([
    ['/native', { id: expect.any(String), path: 'notes.txt', line: 1, text: 'one' }],
  ]);
  expect(pendingSnippets('/native')).toEqual([]);
});

test('a box closes once its comment is sent, whichever pane it was sent from', () => {
  const session = openEditor('/sent', 'notes.txt', 'one\ntwo\n');

  startComment(session, 1, 1);

  const id = session.status.commenting?.id ?? '';

  markSent('/sent', [{ id, path: 'notes.txt', line: 1, text: 'one', note: 'Why?' }], {
    key: 'DEMO-1',
    summary: 'Fix the thing',
  });

  expect(session.status.commenting).toBeUndefined();
});
