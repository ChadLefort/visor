/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, test } from 'bun:test';

import { FakeEventSource } from '../testing/event-source.fixture';
import { draftKey, isDraftDirty } from './drafts';
import { dropEdits, landEdits, readEdits, takeEdits } from './hand-over';
import type { HeldEdits } from './hand-over';
import { openEditor } from './session.fixture';

const PATH = 'notes.txt';
const DISK = 'one\ntwo\n';

const realEventSource = globalThis.EventSource;

beforeEach(() => {
  globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;
});

afterEach(() => {
  FakeEventSource.opened = [];
  globalThis.EventSource = realEventSource;
});

const open = (folder: string) => openEditor(folder, PATH, DISK);

const disk = (text: string, revision: string) => ({
  path: PATH,
  text,
  revision,
  size: text.length,
});

const edited = (folder: string) => {
  const session = open(folder);

  session.view?.dispatch({
    changes: { from: 3, insert: ' and a half' },
    selection: { anchor: 5, head: 14 },
  });

  return session;
};

const held = (folder: string): HeldEdits => {
  const edits = readEdits(draftKey(folder, PATH));

  if (!edits) throw new Error(`Nothing is held for ${folder}`);

  return edits;
};

test('unsaved edits move with their cursor, and the first page goes back to the disk', async () => {
  const from = edited('/from');
  const to = open('/to');
  const edits = held('/from');

  expect(await takeEdits(to.key, edits)).toBe(true);
  expect(to.view?.state.doc.toString()).toBe('one and a half\ntwo\n');
  expect(to.view?.state.selection.main).toMatchObject({ anchor: 5, head: 14 });
  expect(to.status).toMatchObject({ dirty: true, changedOnDisk: false });
  expect(isDraftDirty(to.key)).toBe(true);

  expect(dropEdits(from.key, edits.text, disk(DISK, 'rev-1'))).toBe(true);
  expect(from.view?.state.doc.toString()).toBe(DISK);
  expect(isDraftDirty(from.key)).toBe(false);
});

test('edits wait for the file to open', async () => {
  edited('/early');

  const taken = takeEdits(draftKey('/late', PATH), held('/early'));
  const to = open('/late');

  landEdits(to);

  expect(await taken).toBe(true);
  expect(to.view?.state.doc.toString()).toBe('one and a half\ntwo\n');
});

test('a file with its own unsaved edits keeps them', async () => {
  edited('/mine');

  const to = open('/theirs');

  to.view?.dispatch({ changes: { from: 0, insert: 'zero\n' } });

  expect(await takeEdits(to.key, held('/mine'))).toBe(false);
  expect(to.view?.state.doc.toString()).toBe('zero\none\ntwo\n');
});

test('edits made over an older copy still conflict with the disk', async () => {
  edited('/old');

  const to = open('/new');

  expect(await takeEdits(to.key, { ...held('/old'), revision: 'rev-0' })).toBe(true);
  expect(to.revision).toBe('rev-0');
  expect(to.status).toMatchObject({ dirty: true, changedOnDisk: true });
});

test('something typed after the edits were read is never dropped', () => {
  const from = edited('/typing');
  const { text } = held('/typing');

  from.view?.dispatch({ changes: { from: 0, insert: 'more ' } });

  expect(dropEdits(from.key, text, disk(DISK, 'rev-1'))).toBe(false);
  expect(from.view?.state.doc.toString()).toBe('more one and a half\ntwo\n');
});
