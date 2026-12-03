import { expect, test } from 'bun:test';

import { EditorState } from '@codemirror/state';

import {
  discardDraft,
  draftKey,
  hasDrafts,
  isDraftDirty,
  keepDraft,
  readDraft,
  reopenDraft,
  setDraftDirty,
} from './drafts';

const state = (doc: string) => EditorState.create({ doc });

test('keeps each file’s state per directory and file, edited or not', () => {
  const key = draftKey('/repo', 'a.ts');
  const saved = state('one');

  keepDraft(key, { state: state('two'), saved: saved.doc, revision: 'r1' });
  expect(readDraft(key)?.state.doc.toString()).toBe('two');
  expect(readDraft(draftKey('/repo', 'b.ts'))).toBeUndefined();
  expect(readDraft(draftKey('/other', 'a.ts'))).toBeUndefined();

  keepDraft(key, { state: saved, saved: saved.doc, revision: 'r1' });
  expect(readDraft(key)?.state.doc.toString()).toBe('one');
  discardDraft(key);
});

test('only unsaved edits count for leaving the page', () => {
  const key = draftKey('/repo', 'dirty.ts');

  expect(hasDrafts()).toBe(false);
  setDraftDirty(key, true);
  expect(hasDrafts()).toBe(true);
  expect(isDraftDirty(key)).toBe(true);
  setDraftDirty(key, false);
  expect(hasDrafts()).toBe(false);
});

test('closing a file that’s showing stops it keeping its state as it leaves', () => {
  const key = draftKey('/repo', 'closed.ts');
  const saved = state('one');

  setDraftDirty(key, true);
  discardDraft(key);
  expect(isDraftDirty(key)).toBe(false);
  keepDraft(key, { state: saved, saved: saved.doc, revision: 'r1' });
  expect(readDraft(key)).toBeUndefined();
});

test('opening it again means later states are kept as usual', () => {
  const key = draftKey('/repo', 'reopened.ts');
  const saved = state('one');

  discardDraft(key);
  reopenDraft(key);
  keepDraft(key, { state: saved, saved: saved.doc, revision: 'r1' });
  expect(readDraft(key)).toMatchObject({ revision: 'r1' });
  discardDraft(key);
  reopenDraft(key);
});
