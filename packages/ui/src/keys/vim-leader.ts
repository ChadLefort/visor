import { mappingKeys } from '@visor/shared/code/vim-mappings';
import type { VimMapping } from '@visor/shared/code/vim-mappings';
import { definition, keyActions } from '@visor/shared/navigation/keybindings';
import type { KeyAction } from '@visor/shared/navigation/keybindings';

import { VIM_ATTRIBUTE, VIM_SELECTOR } from '../vim/dom';
import { keysFor, vimMappings } from './keymap';
import type { KeyPress } from './keymap';

const LEADER = keyActions().filter((action) => definition(action).group === 'leader');

const asChord = (key: string) => (key === '<Space>' ? 'Space' : key);

export const leaderKeysTaken = ({ mode, from }: VimMapping): KeyAction[] => {
  const keys = mappingKeys(from).map(asChord);

  if (mode === 'insert' || keys[0] !== 'Space') return [];

  return LEADER.filter((action) =>
    keysFor(action).some((key) => {
      const chords = key.split(' ');
      const shared = Math.min(chords.length, keys.length);

      return chords.slice(0, shared).join(' ') === keys.slice(0, shared).join(' ');
    }),
  );
};

type MappedLeaderRun = (mapping: VimMapping, target: Element) => void;

let runInVim: MappedLeaderRun | undefined;

// Registered lazily by editors so CodeMirror Vim stays out of the initial bundle.
export const handMappedLeaderTo = (run: MappedLeaderRun) => {
  runInVim = run;
};

const vimKey = ({ key }: KeyPress) => (key === ' ' ? '<Space>' : key);

// A plain text field's one-line Vim has none of the owner's mappings, which are CodeMirror's.
const editorMode = (target: Element) => {
  if (target instanceof HTMLInputElement) return undefined;

  const mode = target.closest(VIM_SELECTOR.editor)?.getAttribute(VIM_ATTRIBUTE.editor);

  if (mode === 'normal') return mode;

  return mode?.startsWith('visual') ? 'visual' : undefined;
};

export const startsMappedLeader = (pressed: readonly KeyPress[], target: Element) => {
  const mode = editorMode(target);
  const typed = pressed.map(vimKey).join('');

  return vimMappings().some((mapping) => mapping.mode === mode && mapping.from.startsWith(typed));
};

export const runMappedLeader = (pressed: readonly KeyPress[], target: EventTarget | undefined) => {
  if (!runInVim || !(target instanceof Element)) return false;

  const mode = editorMode(target);
  const typed = pressed.map(vimKey).join('');
  const found = vimMappings().find((mapping) => mapping.mode === mode && mapping.from === typed);

  if (found) runInVim(found, target);

  return Boolean(found);
};
