import { expect, test } from 'bun:test';

import { pickMessage } from '@visor/shared/browser/browser-pick';
import { withFiles } from '@visor/shared/composer/uploads';

import { pendingText } from './pending-text';

const pick = pickMessage({
  kind: 'view',
  url: 'http://localhost:3000/chambers',
  title: 'Chambers',
  image: 'iVBORw0KGgo=',
  size: { width: 1, height: 1 },
});

test('a queued message names its pick instead of showing its markup', () => {
  const text = `Make this one full width.\n\n${pick}`;

  expect(pendingText({ text, images: 1 })).toBe(
    'Make this one full width. 🎯 http://localhost:3000/chambers',
  );
});

test('a queued message names its files instead of listing their paths', () => {
  const id = 'a'.repeat(32);
  const file = { id, name: 'notes.txt', path: `/data/uploads/${id}/notes.txt`, size: 12 };

  expect(pendingText({ text: withFiles('Read this', [file]), images: 0 })).toBe(
    'Read this 📎 notes.txt',
  );
});
