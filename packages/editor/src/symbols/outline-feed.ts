import { createStore, useStore } from 'zustand';

import { followViewPreference, viewPreference } from '../file-editor/view-preferences';
import type { SymbolNode } from './tree';

/** What the Code view's panes need of the editor, whose session lives outside React. */
export type OutlineFile = {
  path: string;
  hasServer: boolean;
  /** Whether this is that editor, of however many are showing. */
  isView: (view: object) => boolean;
  go: (symbol: SymbolNode) => void;
  focus: () => void;
  startServer: () => Promise<void>;
};

type OutlineStatus = 'waiting' | 'ready' | 'no-answer' | 'stopped' | 'no-server';

type Outline = {
  file?: OutlineFile;
  status: OutlineStatus;
  /** Whether the file showing has a running language server to ask. */
  connected: boolean;
  symbols: readonly SymbolNode[];
  /** The symbols the cursor is inside, outermost first. */
  trail: readonly SymbolNode[];
};

const NOTHING: Outline = { status: 'waiting', connected: false, symbols: [], trail: [] };

const outline = createStore<Outline>()(() => NOTHING);
let panels = 0;
const askers = new Set<() => void>();

export const readOutline = outline.getState;

const replaceOutline = (next: Outline) => outline.setState(next, true);

export const setOutline = (change: Partial<Outline>) => outline.setState(change);

/** Hears when there's something new to ask for, so asking doesn't wait for an edit. */
export const watchOutlineAsks = (ask: () => void) => {
  askers.add(ask);

  return () => {
    askers.delete(ask);
  };
};

export const askOutlineAgain = () => {
  for (const ask of askers) ask();
};

/** The file the Code view's panes follow: the last editor opened or focused. */
export const followOutlineFile = (file: OutlineFile) => {
  if (readOutline().file === file) return;

  replaceOutline({ ...NOTHING, file, status: file.hasServer ? 'waiting' : 'no-server' });
  askOutlineAgain();
};

export const leaveOutlineFile = (file: OutlineFile) => {
  if (readOutline().file === file) replaceOutline(NOTHING);
};

/** Only the panel showing or breadcrumbs that are on have anyone wanting the answer. */
export const outlineWanted = () => panels > 0 || viewPreference('breadcrumbs');

followViewPreference('breadcrumbs', askOutlineAgain);

/** For as long as the panel's showing. */
export const showingSymbolPanel = () => {
  panels += 1;
  askOutlineAgain();

  return () => {
    panels -= 1;
  };
};

/** Into the panel's list, or its filter if the list is empty, for the key between panes. */
export const focusSymbolPanel = () => {
  const panel = document.querySelector('[data-symbol-panel]');

  const find = (selector: string) => panel?.querySelector<HTMLElement>(selector);

  (find('[role="row"][data-active]') ?? find('[role="row"]') ?? find('input'))?.focus();

  return Boolean(panel);
};

export const useOutline = () => useStore(outline);

/** For what doesn't need the whole list, which only changes when the cursor crosses a symbol. */
export const useOutlineTrail = () => useStore(outline, (state) => state.trail);
