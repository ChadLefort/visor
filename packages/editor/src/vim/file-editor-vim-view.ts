import { toggleFold, unfoldAll, unfoldCode } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import { Vim } from '@replit/codemirror-vim';
import type { CodeMirror } from '@replit/codemirror-vim';

import { closeAllFolds, closeFold, lineAfterMove, rowOf } from '../file-editor/folds';
import { filePath, setWrapIn, wrapsIn } from '../file-editor/per-language';
import { setViewPreference, viewPreference } from '../file-editor/view-preferences';
import type { ViewPreference } from '../file-editor/view-preferences';

type VimConnection = {
  viewOf: (cm: CodeMirror) => EditorView;
  say: (view: EditorView, text: string) => void;
};

const FOLD_ACTIONS = {
  toggle: { run: toggleFold, nothing: 'Nothing to fold here' },
  close: { run: closeFold, nothing: 'Nothing to fold here' },
  open: { run: unfoldCode, nothing: 'No fold here' },
  openAll: { run: unfoldAll, nothing: 'No folds to open' },
  closeAll: { run: closeAllFolds, nothing: 'Nothing to fold here' },
};

const defineFoldKeys = ({ viewOf, say }: VimConnection) => {
  for (const [action, { run, nothing }] of Object.entries(FOLD_ACTIONS)) {
    Vim.defineAction(`fold-${action}`, (cm: CodeMirror) => {
      const view = viewOf(cm);

      if (!run(view)) say(view, nothing);
    });
  }

  Vim.defineMotion('expandToLine', (cm, head, { repeat }) => {
    const { state } = viewOf(cm);
    const line = lineAfterMove(state, head.line + 1, (repeat ?? 1) - 1);

    return { line: rowOf(state, line).last - 1, ch: Infinity };
  });
};

// Vim asks for the value with nothing given, and for the local value too, so `set` runs twice.
const preferenceOption = (preference: ViewPreference) => (value?: unknown) => {
  if (typeof value === 'boolean') setViewPreference(preference, value);

  return viewPreference(preference);
};

const wrapOption = (viewOf: VimConnection['viewOf']) => (value?: unknown, cm?: CodeMirror) => {
  const path = cm ? viewOf(cm).state.facet(filePath) : '';

  if (typeof value === 'boolean') setWrapIn(path, value);

  return wrapsIn(path);
};

const defineSetOptions = (viewOf: VimConnection['viewOf']) => {
  Vim.defineOption('wrap', undefined, 'boolean', [], wrapOption(viewOf));
  Vim.defineOption(
    'relativenumber',
    undefined,
    'boolean',
    ['rnu'],
    preferenceOption('relativeNumbers'),
  );

  // Numbers are always on here, so `:set number` is the way back from relative ones.
  Vim.defineOption('number', undefined, 'boolean', ['nu'], (value?: unknown) => {
    if (value === true) setViewPreference('relativeNumbers', false);

    return !viewPreference('relativeNumbers');
  });
};

export const defineViewKeys = (connection: VimConnection) => {
  defineFoldKeys(connection);
  defineSetOptions(connection.viewOf);
};
