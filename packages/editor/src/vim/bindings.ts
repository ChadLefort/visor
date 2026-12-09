import type { EditorLookGroup } from '@visor/ui/vim/key-looks';

import { NO_SERVER } from '../lsp/language';
import {
  EXPAND_SELECTION,
  FILE_SYMBOLS,
  FIND_REFERENCES,
  GO_TO_DEFINITION,
  GO_TO_IMPLEMENTATION,
  GO_TO_TYPE,
  MOVE_TAB_LEFT,
  MOVE_TAB_RIGHT,
  NEXT_CHANGE,
  NEXT_ERROR,
  NEXT_REVIEW,
  NEXT_TAB,
  PREVIOUS_CHANGE,
  PREVIOUS_ERROR,
  PREVIOUS_REVIEW,
  PREVIOUS_TAB,
  SEND_ERROR,
  SHOW_HOVER,
  SHOW_SIGNATURE,
  SHRINK_SELECTION,
} from '../tab-commands';

type Context = 'normal' | 'visual' | 'insert' | undefined;

type BindingAction =
  string | readonly [command: string, unavailable?: string] | { operator: string };

type EditorBinding = readonly [
  keys: string,
  label: string,
  look?: EditorLookGroup,
  action?: BindingAction,
  contexts?: readonly Context[],
  visual?: boolean,
];

export const EDITOR_BINDINGS: readonly EditorBinding[] = [
  ['gd', 'Go to definition', 'symbols', [GO_TO_DEFINITION, NO_SERVER]],
  ['gy', 'Go to type definition', 'symbols', [GO_TO_TYPE, NO_SERVER]],
  ['gI', 'Go to implementation', 'symbols', [GO_TO_IMPLEMENTATION, NO_SERVER]],
  ['gr', 'Find references', 'symbols', [FIND_REFERENCES, NO_SERVER]],
  ['gO', 'Symbols in this file', 'symbols', [FILE_SYMBOLS, NO_SERVER]],
  ['<C-o>', 'Jump back', 'motions', 'jumpOlder'],
  ['<C-i>', 'Jump forward', 'motions', 'jumpNewer'],
  ['K', 'Show the type here', 'symbols', [SHOW_HOVER, NO_SERVER]],
  ['gK', 'Show what this call takes', 'text', [SHOW_SIGNATURE, NO_SERVER]],
  [']d', 'Next error', 'problems', [NEXT_ERROR, NO_SERVER]],
  ['[d', 'Previous error', 'problems', [PREVIOUS_ERROR, NO_SERVER]],
  [']h', 'Next change from HEAD', 'changes', [NEXT_CHANGE]],
  ['[h', 'Previous change from HEAD', 'changes', [PREVIOUS_CHANGE]],
  [']r', 'Next change to review', 'changes', [NEXT_REVIEW, 'No changes to review']],
  ['[r', 'Previous change to review', 'changes', [PREVIOUS_REVIEW, 'No changes to review']],
  ['gA', 'Add this error to next message', 'problems', [SEND_ERROR, NO_SERVER]],
  ['gs', 'Add to next message', 'messages', { operator: 'pickForAgent' }, [undefined], true],
  ['gss', 'Add this line to next message', 'messages'],
  [
    'gC',
    'Comment on these lines',
    'messages',
    { operator: 'commentOnSelection' },
    [undefined],
    true,
  ],
  ['gCC', 'Comment on this line', 'messages'],
  ['gc', 'Toggle code comment', undefined, undefined, undefined, true],
  ['gcc', 'Toggle code comment on this line'],
  ['s', 'Jump to a label on screen', 'motions', undefined, undefined, true],
  [
    'ys',
    'Surround a motion, then a character',
    undefined,
    { operator: 'surroundAdd' },
    [undefined],
  ],
  ['yss', 'Surround this line'],
  ['ds', 'Delete what surrounds the cursor'],
  ['cs', 'Change what surrounds the cursor'],
  ['S', 'Surround the selection', undefined, { operator: 'surroundAdd' }, ['visual'], true],
  ['<A-j>', 'Move lines down', undefined, 'moveLinesDown', ['normal', 'visual', 'insert'], true],
  ['<A-k>', 'Move lines up', undefined, 'moveLinesUp', ['normal', 'visual', 'insert'], true],
  ['<A-o>', 'Expand selection', 'motions', [EXPAND_SELECTION], ['normal', 'visual'], true],
  ['<A-i>', 'Shrink selection', 'motions', [SHRINK_SELECTION], ['normal', 'visual'], true],
  ['<C-Space>', 'Expand selection', 'motions', [EXPAND_SELECTION], ['normal', 'visual'], true],
  ['<BS>', 'Shrink selection', 'motions', [SHRINK_SELECTION], ['visual'], true],
  ['gt', 'Next tab', 'tabs', [NEXT_TAB]],
  ['gT', 'Previous tab', 'tabs', [PREVIOUS_TAB]],
  [']b', 'Next tab', 'tabs', [NEXT_TAB]],
  ['[b', 'Previous tab', 'tabs', [PREVIOUS_TAB]],
  [']B', 'Move tab right', 'tabs', [MOVE_TAB_RIGHT]],
  ['[B', 'Move tab left', 'tabs', [MOVE_TAB_LEFT]],
  ['L', 'Next tab', 'tabs', [NEXT_TAB]],
  ['H', 'Previous tab', 'tabs', [PREVIOUS_TAB]],
  ['za', 'Toggle fold', 'text', 'fold-toggle'],
  ['zc', 'Close fold', 'text', 'fold-close'],
  ['zo', 'Open fold', 'text', 'fold-open'],
  ['zR', 'Open all folds', 'text', 'fold-openAll'],
  ['zM', 'Close all folds', 'text', 'fold-closeAll'],
];

const nameOf = (action?: BindingAction) =>
  typeof action === 'object' ? ('operator' in action ? action.operator : action[0]) : action;

export const vimKeyOf = (name: string) =>
  EDITOR_BINDINGS.find(([, , , action]) => nameOf(action) === name)?.[0];
