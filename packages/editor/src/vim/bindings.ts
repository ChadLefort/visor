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
  action?: BindingAction,
  contexts?: readonly Context[],
  visual?: boolean,
];

export const EDITOR_BINDINGS: readonly EditorBinding[] = [
  ['gd', 'Go to definition', [GO_TO_DEFINITION, NO_SERVER]],
  ['gy', 'Go to type definition', [GO_TO_TYPE, NO_SERVER]],
  ['gI', 'Go to implementation', [GO_TO_IMPLEMENTATION, NO_SERVER]],
  ['gr', 'Find references', [FIND_REFERENCES, NO_SERVER]],
  ['gO', 'Symbols in this file', [FILE_SYMBOLS, NO_SERVER]],
  ['<C-o>', 'Jump back', 'jumpOlder'],
  ['<C-i>', 'Jump forward', 'jumpNewer'],
  ['K', 'Show the type here', [SHOW_HOVER, NO_SERVER]],
  ['gK', 'Show what this call takes', [SHOW_SIGNATURE, NO_SERVER]],
  [']d', 'Next error', [NEXT_ERROR, NO_SERVER]],
  ['[d', 'Previous error', [PREVIOUS_ERROR, NO_SERVER]],
  [']h', 'Next change from HEAD', [NEXT_CHANGE]],
  ['[h', 'Previous change from HEAD', [PREVIOUS_CHANGE]],
  [']r', 'Next change to review', [NEXT_REVIEW, 'No changes to review']],
  ['[r', 'Previous change to review', [PREVIOUS_REVIEW, 'No changes to review']],
  ['gA', 'Add this error to next message', [SEND_ERROR, NO_SERVER]],
  ['gs', 'Add to next message', { operator: 'pickForAgent' }, [undefined], true],
  ['gss', 'Add this line to next message'],
  ['gC', 'Comment on these lines', { operator: 'commentOnSelection' }, [undefined], true],
  ['gCC', 'Comment on this line'],
  ['gc', 'Toggle code comment', undefined, undefined, true],
  ['gcc', 'Toggle code comment on this line'],
  ['s', 'Jump to a label on screen', undefined, undefined, true],
  ['ys', 'Surround a motion, then a character', { operator: 'surroundAdd' }, [undefined]],
  ['yss', 'Surround this line'],
  ['ds', 'Delete what surrounds the cursor'],
  ['cs', 'Change what surrounds the cursor'],
  ['S', 'Surround the selection', { operator: 'surroundAdd' }, ['visual'], true],
  ['<A-j>', 'Move lines down', 'moveLinesDown', ['normal', 'visual', 'insert'], true],
  ['<A-k>', 'Move lines up', 'moveLinesUp', ['normal', 'visual', 'insert'], true],
  ['<A-o>', 'Expand selection', [EXPAND_SELECTION], ['normal', 'visual'], true],
  ['<A-i>', 'Shrink selection', [SHRINK_SELECTION], ['normal', 'visual'], true],
  ['<C-Space>', 'Expand selection', [EXPAND_SELECTION], ['normal', 'visual'], true],
  ['<BS>', 'Shrink selection', [SHRINK_SELECTION], ['visual'], true],
  ['gt', 'Next tab', [NEXT_TAB]],
  ['gT', 'Previous tab', [PREVIOUS_TAB]],
  [']b', 'Next tab', [NEXT_TAB]],
  ['[b', 'Previous tab', [PREVIOUS_TAB]],
  [']B', 'Move tab right', [MOVE_TAB_RIGHT]],
  ['[B', 'Move tab left', [MOVE_TAB_LEFT]],
  ['L', 'Next tab', [NEXT_TAB]],
  ['H', 'Previous tab', [PREVIOUS_TAB]],
  ['za', 'Toggle fold', 'fold-toggle'],
  ['zc', 'Close fold', 'fold-close'],
  ['zo', 'Open fold', 'fold-open'],
  ['zR', 'Open all folds', 'fold-openAll'],
  ['zM', 'Close all folds', 'fold-closeAll'],
];

const nameOf = (action?: BindingAction) =>
  typeof action === 'object' ? ('operator' in action ? action.operator : action[0]) : action;

export const vimKeyOf = (name: string) =>
  EDITOR_BINDINGS.find(([, , action]) => nameOf(action) === name)?.[0];
