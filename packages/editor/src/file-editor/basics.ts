import { closeBrackets } from '@codemirror/autocomplete';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { EditorView } from '@codemirror/view';

import { lspLanguage } from '../lsp/language';
import { indentCompartment } from './indent';
import { filePath, indentFor } from './per-language';
import { matchingTags } from './tags';
import { wordCompletion } from './word-completion';

// LazyVim's scrolloff of 4, in this theme's 23px lines, from a caret a little shorter than its line.
// Sideways it stays at CodeMirror's own.
const SCROLL_MARGIN = { x: 5, y: 4 * 23 + 3 };

/** Indents, brackets and the rest of what any editor's expected to do with this file's text. */
export const editorBasics = (path: string, text: string) => [
  filePath.of(path),
  indentCompartment.of(indentFor(text, path)),
  indentOnInput(),
  bracketMatching(),
  closeBrackets(),
  matchingTags,
  EditorView.cursorScrollMargin.of(SCROLL_MARGIN),
  // A file with a server waits for it, and only one of these menus can be set up at a time.
  lspLanguage(path) ? [] : wordCompletion,
];
