import type { EditorState, StateEffect, Text } from '@codemirror/state';
import { useEffect } from 'react';
import { createStore, useStore } from 'zustand';

import type { TextFile } from './session';

/** How to undo a rename or code action that wrote other files as well as this one. */
export type FileUndo = {
  others: { path: string; text: string; revision: string }[];
  /** This file before the change and after it, which is what keeps the offer open. */
  before: Text;
  after: Text;
  /** Whether it matched the disk before, so undoing has to save it too. */
  wasSaved: boolean;
};

/** An open file's text, cursor, scroll and undo history, kept when another file takes the editor. */
export type FileDraft = {
  state: EditorState;
  saved: Text;
  revision: string;
  scroll?: StateEffect<unknown>;
  /** Whether its state holds Vim's keys. */
  vim?: boolean;
  /** How it ends its lines, which its state doesn't hold and a save has to put back. */
  crlf?: boolean;
  /** More than one kind of line ending, which a save can't keep. */
  mixedEndings?: boolean;
  /** A comment box left open, with what's been typed in it. */
  commenting?: { id: string; first: number; last: number; note: string; whole?: true };
  fileUndo?: FileUndo;
  /** What's on disk, while comparing with it. Its state holds the differences. */
  comparing?: TextFile;
  /** The file's been deleted on disk, and this is all that's left of it. */
  gone?: boolean;
};

const drafts = new Map<string, FileDraft>();
const reviewing = new Set<string>();
const discarded = new Set<string>();
const dirty = createStore<{ keys: ReadonlySet<string> }>()(() => ({ keys: new Set() }));

export const draftKey = (folder: string, path: string) => `${folder}\0${path}`;

export const readDraft = (key: string) => drafts.get(key);

/** Notes whether a file has edits Visor hasn't saved, for its tab and for leaving the page. */
export const setDraftDirty = (key: string, isDirty: boolean) => {
  const { keys } = dirty.getState();

  if (keys.has(key) === isDirty) return;

  const next = new Set(keys);

  if (isDirty) next.add(key);
  else next.delete(key);

  dirty.setState({ keys: next });
};

export const isDraftDirty = (key: string) => dirty.getState().keys.has(key);

/** Notes whether a file has changes showing to review, which a removal shouldn't take away. */
export const setDraftReviewing = (key: string, isReviewing: boolean) => {
  if (isReviewing) reviewing.add(key);
  else reviewing.delete(key);
};

export const isDraftReviewing = (key: string) => reviewing.has(key);

export const useDirtyDrafts = () => useStore(dirty, (state) => state.keys);

export const hasDrafts = () => dirty.getState().keys.size > 0;

/** Asks before leaving Visor with unsaved edits, in any file and from any view. */
export const useLeaveGuard = () => {
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (hasDrafts()) event.preventDefault();
    };

    window.addEventListener('beforeunload', guard);

    return () => window.removeEventListener('beforeunload', guard);
  }, []);
};

/** Keeps a file's state as it leaves the editor, unless its tab was closed while it was showing. */
export const keepDraft = (key: string, draft: FileDraft) => {
  if (discarded.delete(key)) drafts.delete(key);
  else drafts.set(key, draft);
};

/** A save that finished after leaving the file: its kept state is what's on disk now. */
export const keepSavedDraft = (key: string, saved: Text, revision: string, state?: EditorState) => {
  const draft = drafts.get(key);

  if (draft) drafts.set(key, { ...draft, ...(state ? { state } : {}), saved, revision });
};

/** Forgets a closed file, including when it's still showing and about to try keeping its state. */
export const discardDraft = (key: string) => {
  drafts.delete(key);
  discarded.add(key);
  reviewing.delete(key);
  setDraftDirty(key, false);
};

/** The file is open again, so a close from before doesn't apply to it. */
export const reopenDraft = (key: string) => discarded.delete(key);
