import { createStore, useStore } from 'zustand';

import { followViewPreference, viewPreference } from '../file-editor/view-preferences';
import type { SymbolNode } from './tree';

export type OutlineFile = {
  path: string;
  hasServer: boolean;
  isView: (view: object) => boolean;
  go: (symbol: SymbolNode) => void;
  focus: () => void;
  startServer: () => Promise<void>;
};

type OutlineStatus = 'waiting' | 'ready' | 'no-answer' | 'stopped' | 'no-server';

type Outline = {
  file?: OutlineFile;
  status: OutlineStatus;
  connected: boolean;
  symbols: readonly SymbolNode[];
  trail: readonly SymbolNode[];
};

const NOTHING: Outline = { status: 'waiting', connected: false, symbols: [], trail: [] };

const outline = createStore<Outline>()(() => NOTHING);
let panels = 0;
const askers = new Set<() => void>();

export const readOutline = outline.getState;

const replaceOutline = (next: Outline) => outline.setState(next, true);

export const setOutline = (change: Partial<Outline>) => outline.setState(change);

export const watchOutlineAsks = (ask: () => void) => {
  askers.add(ask);

  return () => {
    askers.delete(ask);
  };
};

export const askOutlineAgain = () => {
  for (const ask of askers) ask();
};

export const followOutlineFile = (file: OutlineFile) => {
  if (readOutline().file === file) return;

  replaceOutline({ ...NOTHING, file, status: file.hasServer ? 'waiting' : 'no-server' });
  askOutlineAgain();
};

export const leaveOutlineFile = (file: OutlineFile) => {
  if (readOutline().file === file) replaceOutline(NOTHING);
};

export const outlineWanted = () => panels > 0 || viewPreference('breadcrumbs');

followViewPreference('breadcrumbs', askOutlineAgain);

export const showingSymbolPanel = () => {
  panels += 1;
  askOutlineAgain();

  return () => {
    panels -= 1;
  };
};

export const focusSymbolPanel = () => {
  const panel = document.querySelector('[data-symbol-panel]');

  const find = (selector: string) => panel?.querySelector<HTMLElement>(selector);

  (find('[role="row"][data-active]') ?? find('[role="row"]') ?? find('input'))?.focus();

  return Boolean(panel);
};

export const useOutline = () => useStore(outline);

export const useOutlineTrail = () => useStore(outline, (state) => state.trail);
