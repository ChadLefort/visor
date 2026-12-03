import { expect, test } from 'bun:test';

import { formatSize, messageFiles, withFiles } from './uploads';
import fixtures from './uploads.fixtures.json';

const ID = 'a'.repeat(32);
const OTHER = 'b'.repeat(32);

test('files go after the text as lines Visor reads, and come back out as chips', () => {
  const files = [
    { id: ID, name: 'Q3 (final).pdf', size: 1_300_000, path: `/p/uploads/${ID}/Q3 (final).pdf` },
    { id: OTHER, name: 'notes.txt', size: 512, path: `/p/uploads/${OTHER}/notes.txt` },
  ];

  const text = withFiles('Look at these.', files);

  expect(text).toBe(
    `Look at these.\n\n📎 Q3 (final).pdf (1.2 MB) /p/uploads/${ID}/Q3 (final).pdf\n📎 notes.txt (512 B) /p/uploads/${OTHER}/notes.txt`,
  );
  expect(messageFiles(text)).toEqual({
    text: 'Look at these.',
    files: [
      { id: ID, name: 'Q3 (final).pdf', size: '1.2 MB', path: `/p/uploads/${ID}/Q3 (final).pdf` },
      { id: OTHER, name: 'notes.txt', size: '512 B', path: `/p/uploads/${OTHER}/notes.txt` },
    ],
  });
});

test('a message of only files, and text that just mentions a paperclip, both read right', () => {
  const only = withFiles('', [
    { id: ID, name: 'a.zip', size: 2048, path: `/p/uploads/${ID}/a.zip` },
  ]);

  expect(only).toBe(`📎 a.zip (2.0 KB) /p/uploads/${ID}/a.zip`);
  expect(messageFiles(only).text).toBe('');
  expect(messageFiles('📎 not a file (big) somewhere').files).toEqual([]);
  expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB');
});

// The iPhone app reads the same file, so its copy of these rules can't drift from them.
test('the cases the phone shares read the same here', () => {
  for (const { bytes, text } of fixtures.sizes) expect(formatSize(bytes)).toBe(text);

  for (const { text, files, message } of fixtures.lists) {
    expect(withFiles(text, files)).toBe(message);
  }

  for (const { message, text, files } of fixtures.reads) {
    expect(messageFiles(message)).toEqual({ text, files });
  }
});
