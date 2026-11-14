import { EDITOR_BINDINGS } from './bindings';

/** One of Vim's keys in the file editor, as which-key and the key guide show it. */
export type EditorKey = { keys: string; label: string; visual?: boolean };

/** The keys added to Vim's own in the file editor. They aren't in the keymap, since Vim reads them. */
export const EDITOR_KEYS: readonly EditorKey[] = EDITOR_BINDINGS.map(
  ([keys, label, , , visual]) => ({
    keys: keys
      .replace(
        /<([CA])-([^>]+)>/g,
        (_, modifier: string, key: string) =>
          `${modifier === 'C' ? 'Ctrl' : 'Alt'}-${key.length === 1 ? key.toUpperCase() : key}`,
      )
      .replace('<BS>', 'Backspace'),
    label,
    visual,
  }),
);

// The usual ones of Vim's own, so which-key doesn't look like the whole list without them.
const VIM_KEYS: readonly EditorKey[] = [
  { keys: 'gg', label: 'Top of the file', visual: true },
  { keys: 'gv', label: 'Last selection', visual: true },
  { keys: 'gu', label: 'Lowercase', visual: true },
  { keys: 'gU', label: 'Uppercase', visual: true },
];

/** The menu of suggestions while typing, in insert mode or without Vim. */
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

/** Text objects, from LazyVim's mini.ai and Vim's own, for after an operator or in visual mode. */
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

/** The keys in Vim's buffer while surround waits for a character, or for a tag's name. */
export const SURROUND_READ = '';
export const SURROUND_READ_TAG = '';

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

/** What Vim's waiting for the rest of, and the key that makes an operator mean this line. */
export type PendingKeys = {
  typed: string;
  state: 'normal' | 'visual' | 'operator';
  line?: string;
  /** The operator, which for `d`, `c` and `y` can go on to surround's `s`. */
  operator?: string;
};

const SURROUND_OPERATORS = new Set(['delete', 'change', 'yank']);

const afterOperator = (line: string | undefined, operator: string | undefined) => [
  ...(line ? [{ keys: line, label: 'This line' }] : []),
  ...(operator && SURROUND_OPERATORS.has(operator) ? [{ keys: 's', label: 'Surround' }] : []),
  ...AROUND_OR_INSIDE,
];

/** What can come next in Vim's half-typed command, for which-key. */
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
    .map((key) => ({ keys: key.keys.slice(keys.length), label: key.label }));
};
