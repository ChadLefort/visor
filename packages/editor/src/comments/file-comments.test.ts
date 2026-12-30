/** @vitest-environment happy-dom */
import { expect, mock, spyOn, test } from 'bun:test';

import { restoreAfterTest } from '@visor/testing/render.fixture';

import { openEditor } from '../file-editor/session.fixture';
import { addSelectionToMessage } from './file-comments';
import { pendingSnippets } from './snippets';

test('inside a native app, lines for the next message go to the app and not into the page', () => {
  const attach = mock();

  const fetching = spyOn(globalThis, 'fetch').mockImplementation((async () =>
    Response.json({ ok: true })) as unknown as typeof fetch);

  restoreAfterTest(() => fetching.mockRestore());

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
