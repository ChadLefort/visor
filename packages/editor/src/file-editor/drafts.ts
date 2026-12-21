import type { EditorState, StateEffect, Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { CodeEditorConfig } from '@visor/shared/code/code';
import { useEffect } from 'react';
import { createStore, useStore } from 'zustand';

import type { PreparedEdit } from './file-edits';
import type { TextFile } from './session';

export type FileUndo = {
  others: PreparedEdit[];
  before: Text;
  after: Text;
  wasSaved: boolean;
};

export type FileDraft = {
  state: EditorState;
  view?: EditorView;
  editorConfig?: CodeEditorConfig;
  languageLoaded?: boolean;
  scrollTop?: number;
  scrollLeft?: number;
  saved: Text;
  revision: string;
  scroll?: StateEffect<unknown>;
  vim?: boolean;
  crlf?: boolean;
  mixedEndings?: boolean;
  commenting?: { id: string; first: number; last: number; note: string; whole?: true };
  fileUndo?: FileUndo;
  comparing?: TextFile;
  gone?: boolean;
};

const MAX_CLEAN_DRAFTS = 8;
const MAX_LIVE_VIEWS = 8;

const drafts = new Map<string, FileDraft>();
const reviewing = new Set<string>();
const discarded = new Set<string>();
const dirty = createStore<{ keys: ReadonlySet<string> }>()(() => ({ keys: new Set() }));

const retainable = (key: string, draft: FileDraft) =>
  dirty.getState().keys.has(key) ||
  reviewing.has(key) ||
  Boolean(draft.commenting || draft.fileUndo || draft.comparing || draft.gone);

const destroyView = (draft: FileDraft | undefined) => {
  if (!draft?.view) return;

  draft.view.destroy();
  draft.view = undefined;
};

const trimCleanDrafts = () => {
  let clean = 0;

  for (const [key, draft] of drafts) {
    if (!retainable(key, draft)) clean += 1;
  }

  for (const [key, draft] of drafts) {
    if (clean <= MAX_CLEAN_DRAFTS) break;

    if (!retainable(key, draft)) {
      destroyView(draft);
      drafts.delete(key);
      clean -= 1;
    }
  }
};

const trimLiveViews = () => {
  let live = 0;

  for (const draft of drafts.values()) {
    if (draft.view) live += 1;
  }

  for (const draft of drafts.values()) {
    if (live <= MAX_LIVE_VIEWS) break;

    if (draft.view) {
      destroyView(draft);
      live -= 1;
    }
  }
};

export const draftKey = (directory: string, path: string) => `${directory}\0${path}`;

export const readDraft = (key: string) => drafts.get(key);

export const setDraftDirty = (key: string, isDirty: boolean) => {
  const { keys } = dirty.getState();

  if (keys.has(key) === isDirty) return;

  const next = new Set(keys);

  if (isDirty) next.add(key);
  else next.delete(key);

  dirty.setState({ keys: next });
};

export const isDraftDirty = (key: string) => dirty.getState().keys.has(key);

export const setDraftReviewing = (key: string, isReviewing: boolean) => {
  if (isReviewing) reviewing.add(key);
  else reviewing.delete(key);
};

export const isDraftReviewing = (key: string) => reviewing.has(key);

export const useDirtyDrafts = () => useStore(dirty, (state) => state.keys);

export const useLeaveGuard = () => {
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (dirty.getState().keys.size > 0) event.preventDefault();
    };

    window.addEventListener('beforeunload', guard);

    return () => window.removeEventListener('beforeunload', guard);
  }, []);
};

export const keepDraft = (key: string, draft: FileDraft) => {
  const previous = drafts.get(key);

  if (previous?.view && previous.view !== draft.view) destroyView(previous);

  if (discarded.delete(key)) {
    destroyView(draft);
    drafts.delete(key);
  } else {
    drafts.delete(key);
    drafts.set(key, draft);
    trimCleanDrafts();
    trimLiveViews();
  }
};

export const keepSavedDraft = (key: string, saved: Text, revision: string, state?: EditorState) => {
  const draft = drafts.get(key);

  if (!draft) return;

  if (state && draft.view && draft.view.state !== state) destroyView(draft);

  drafts.set(key, { ...draft, ...(state ? { state } : {}), saved, revision });
};

export const discardDraft = (key: string) => {
  destroyView(drafts.get(key));
  drafts.delete(key);
  discarded.add(key);
  reviewing.delete(key);
  setDraftDirty(key, false);
};

export const reopenDraft = (key: string) => discarded.delete(key);
