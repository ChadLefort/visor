import type { EditorLookGroup } from '@visor/ui/vim/key-looks';

import { EDITOR_BINDINGS } from './bindings';
import { ownVimKey } from './own-keys';

export type EditorKey = { keys: string; label: string; look?: EditorLookGroup; visual?: boolean };

/** The keys added to Vim's own in the file editor. They aren't in the keymap, since Vim reads them. */
export const EDITOR_KEYS: readonly EditorKey[] = EDITOR_BINDINGS.map(
  ([keys, label, look, , , visual]) => ({
    keys: keys
      .replaceAll(
        /<([CA])-([^>]+)>/g,
        (_, modifier: string, key: string) =>
          `${modifier === 'C' ? 'Ctrl' : 'Alt'}-${key.length === 1 ? key.toUpperCase() : key}`,
      )
      .replace('<BS>', 'Backspace'),
    label,
    look,
    visual,
  }),
);

const VIM_KEYS: readonly EditorKey[] = [
  { keys: 'gg', label: 'Top of the file', look: 'motions', visual: true },
  { keys: 'gv', label: 'Last selection', look: 'motions', visual: true },
  { keys: 'gu', label: 'Lowercase', look: 'text', visual: true },
  { keys: 'gU', label: 'Uppercase', look: 'text', visual: true },
];

export const COMPLETION_KEYS: readonly EditorKey[] = [
  { keys: 'Ctrl-N', label: 'Next suggestion' },
  { keys: 'Ctrl-P', label: 'Previous suggestion' },
  { keys: 'Enter', label: 'Use this suggestion' },
  { keys: 'Tab', label: 'Use this suggestion' },
  { keys: 'Ctrl-Y', label: 'Use this suggestion' },
  { keys: 'Ctrl-E', label: 'Close the menu' },
  { keys: 'Ctrl-Space', label: 'Open the menu' },
];

export const EDITOR_COMMANDS: readonly EditorKey[] = [
  { keys: ':w', label: 'Save' },
  { keys: ':w!', label: 'Save over changes on disk' },
  { keys: ':wq', label: 'Save and close this pane or tab' },
  { keys: ':x', label: 'Save and close this pane or tab' },
  { keys: ':ask why?', label: 'Ask about these lines now' },
  { keys: ':comment why?', label: 'Comment on these lines' },
  { keys: ':comment', label: 'Open the comment box' },
  { keys: ':%comment', label: 'Comment on the whole file' },
  { keys: ':bn', label: 'Next tab' },
  { keys: ':bp', label: 'Previous tab' },
  { keys: ':bd', label: 'Close tab' },
  { keys: ':q', label: 'Close this pane, or the tab with no split' },
  { keys: ':vs', label: 'Split to the right' },
  { keys: ':vs path', label: 'Open a file in a split to the right' },
  { keys: ':sp', label: 'Split below' },
  { keys: ':sp path', label: 'Open a file in a split below' },
  { keys: ':set wrap', label: 'Wrap long lines' },
  { keys: ':set nowrap', label: 'Don’t wrap long lines' },
  { keys: ':set relativenumber', label: 'Relative line numbers' },
  { keys: ':set number', label: 'Plain line numbers' },
];

export const TEXT_OBJECT_KEYS: readonly EditorKey[] = [
  { keys: 'w', label: 'Word' },
  { keys: 'q', label: 'Quotes' },
  { keys: '"', label: 'Double quotes' },
  { keys: "'", label: 'Single quotes' },
  { keys: '`', label: 'Backticks' },
  { keys: 'b', label: 'Brackets' },
  { keys: '(', label: 'Parentheses' },
  { keys: '[', label: 'Square brackets' },
  { keys: '{', label: 'Braces' },
  { keys: '<', label: 'Angle brackets' },
  { keys: 't', label: 'Tag' },
  { keys: 'p', label: 'Paragraph' },
  { keys: 's', label: 'Sentence' },
  { keys: 'a', label: 'Argument' },
  { keys: 'f', label: 'Function' },
  { keys: 'c', label: 'Class' },
  { keys: 'o', label: 'Block' },
  { keys: 'u', label: 'Call' },
  { keys: 'U', label: 'Call, without dots' },
  { keys: 'd', label: 'Digits' },
  { keys: 'e', label: 'Part of a name' },
  { keys: 'g', label: 'Whole file' },
];

const AROUND_OR_INSIDE: readonly EditorKey[] = [
  { keys: 'a', label: 'Around a text object' },
  { keys: 'i', label: 'Inside a text object' },
];

export const SURROUND_READ = ownVimKey('surround read');
export const SURROUND_READ_TAG = ownVimKey('surround read tag');

const SURROUND_CHARACTERS: readonly EditorKey[] = [
  { keys: ')', label: 'Parentheses' },
  { keys: '(', label: 'Parentheses with spaces' },
  { keys: ']', label: 'Square brackets' },
  { keys: '[', label: 'Square brackets with spaces' },
  { keys: '}', label: 'Braces' },
  { keys: '{', label: 'Braces with spaces' },
  { keys: '>', label: 'Angle brackets' },
  { keys: '"', label: 'Double quotes' },
  { keys: "'", label: 'Single quotes' },
  { keys: '`', label: 'Backticks' },
  { keys: 't', label: 'A tag' },
  { keys: '<', label: 'A tag, as it’s written' },
];

export type PendingKeys = {
  typed: string;
  state: 'normal' | 'visual' | 'operator';
  line?: string;
  operator?: string;
};

const SURROUND_OPERATORS = new Set(['delete', 'change', 'yank']);

const afterOperator = (line: string | undefined, operator: string | undefined) => [
  ...(line ? [{ keys: line, label: 'This line' }] : []),
  ...(operator && SURROUND_OPERATORS.has(operator) ? [{ keys: 's', label: 'Surround' }] : []),
  ...AROUND_OR_INSIDE,
];

export const nextEditorKeys = ({
  typed,
  state,
  line,
  operator,
}: PendingKeys): readonly EditorKey[] => {
  const keys = typed.replace(/^\d+/, '');

  if (keys === SURROUND_READ) return SURROUND_CHARACTERS;

  if (state !== 'normal' && (keys === 'a' || keys === 'i')) return TEXT_OBJECT_KEYS;

  if (state === 'operator') return keys ? [] : afterOperator(line, operator);

  if (!keys) return [];

  return [...EDITOR_KEYS, ...VIM_KEYS]
    .filter(
      (key) =>
        key.keys.length === keys.length + 1 &&
        key.keys.startsWith(keys) &&
        (state === 'normal' || key.visual),
    )
    .map((key) => ({ keys: key.keys.slice(keys.length), label: key.label, look: key.look }));
};
