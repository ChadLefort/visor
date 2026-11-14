import { indentUnit } from '@codemirror/language';
import { Compartment, EditorState } from '@codemirror/state';

type FileIndent = { unit: string; tabSize: number };

/** One source's say in how a file indents. Whatever's left out, it has no opinion on. */
export type IndentRule = { tabs?: boolean; width?: number; tabWidth?: number };

export const indentCompartment = new Compartment();

// Enough of a long file to tell, without reading all of it on every open.
export const SAMPLE_LINES = 2000;
// Past this a step is lining something up, not indenting it.
const WIDEST_STEP = 8;

const TABS: FileIndent = { unit: '\t', tabSize: 4 };

const spaces = (width: number): FileIndent => ({ unit: ' '.repeat(width), tabSize: width });

const TABS_FIRST = /(^|\/)(GNUm|m|M)akefile$|\.(go|mk)$/;
const FOUR_FIRST = /\.(py|pyi|rs)$/;

// For a file with nothing to go on. Make needs its tabs, and these languages' own tools expect them;
// everything else gets LazyVim's two spaces.
const newFileIndent = (path: string) => {
  if (TABS_FIRST.test(path)) return TABS;

  return spaces(FOUR_FIRST.test(path) ? 4 : 2);
};

const tally = (text: string) => {
  const steps = new Map<number, number>();
  let tabbed = 0;
  let spaced = 0;
  let previous = 0;

  for (const line of text.split('\n', SAMPLE_LINES)) {
    const width = /^[ \t]*/.exec(line)?.[0].length ?? 0;

    // A blank line says nothing, and a block comment's stars sit one past its slash.
    if (width === line.trimEnd().length || line[width] === '*') continue;

    if (line.startsWith('\t')) {
      tabbed += 1;
      continue;
    }

    if (width > 0) spaced += 1;

    const step = width - previous;

    // Only going in says how wide a level is: coming out can drop several at once.
    if (step > 1 && step <= WIDEST_STEP) steps.set(step, (steps.get(step) ?? 0) + 1);

    previous = width;
  }

  return { steps, tabbed, spaced };
};

// How this file indents, going by the step most of its lines take in from the one before.
const shownByText = (text: string): IndentRule => {
  const { steps, tabbed, spaced } = tally(text);

  if (tabbed > spaced) return { tabs: true };

  const [width] = [...steps.keys()].toSorted(
    (a, b) => (steps.get(b) ?? 0) - (steps.get(a) ?? 0) || a - b,
  );

  return width ? { tabs: false, width } : {};
};

/** What's chosen for a file, apart from what its text shows. */
type IndentChoices = { editorConfig?: IndentRule; language?: IndentRule };

/**
 * `.editorconfig` first, then what the text shows, then the language's setting, then the defaults,
 * each deciding only what the ones before it left open. `.editorconfig` beats a file that disagrees,
 * as in most editors: it's what the project asked for, and new lines should head that way.
 */
export const chooseIndent = (
  text: string,
  path: string,
  { editorConfig = {}, language = {} }: IndentChoices = {},
): FileIndent => {
  const rules = [editorConfig, shownByText(text), language];
  const fallback = newFileIndent(path);
  const tabs = rules.find((rule) => rule.tabs !== undefined)?.tabs ?? fallback.unit === '\t';
  const width = rules.find((rule) => rule.width)?.width;

  if (tabs) return { unit: '\t', tabSize: editorConfig.tabWidth ?? width ?? TABS.tabSize };

  const steps = width ?? fallback.tabSize;

  return { unit: ' '.repeat(steps), tabSize: editorConfig.tabWidth ?? steps };
};

export const fileIndent = (text: string, path: string, choices?: IndentChoices) => {
  const { unit, tabSize } = chooseIndent(text, path, choices);

  return [indentUnit.of(unit), EditorState.tabSize.of(tabSize)];
};
