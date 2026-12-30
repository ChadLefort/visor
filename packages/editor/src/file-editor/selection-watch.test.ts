/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { restoreAfterTest } from '@visor/testing/render.fixture';

import { watchSelection } from './selection-watch';

test('a selection in the file stops counting while a comment is being written', () => {
  document.body.innerHTML = `
    <div class="cm-selectionBackground"></div>
    <div data-file-editor-comment><textarea></textarea></div>
  `;

  const seen: boolean[] = [];

  restoreAfterTest(watchSelection(document, (selected) => seen.push(selected)));
  document.dispatchEvent(new Event('selectionchange'));
  document.querySelector('textarea')?.focus();
  document.dispatchEvent(new Event('selectionchange'));

  expect([seen.at(0), seen.at(-1)]).toEqual([true, false]);
});
