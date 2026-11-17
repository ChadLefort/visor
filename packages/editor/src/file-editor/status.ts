import { indentUnit, LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import type { EditorState } from '@codemirror/state';

export const languageName = (path: string) =>
  LanguageDescription.matchFilename(languages, path.split('/').at(-1) ?? path)?.name ??
  'Plain text';

/** What the state indents with, however it came to be set. */
export const indentText = (state: EditorState) => {
  const unit = state.facet(indentUnit);

  return unit.includes('\t') ? 'Tabs' : `Spaces: ${unit.length}`;
};

/** The cursor's line and column, counting from one. */
export const cursorPlace = ({ doc, selection }: EditorState) => {
  const { head } = selection.main;
  const line = doc.lineAt(head);

  return { line: line.number, column: head - line.from + 1 };
};

const counted = (count: number, name: string) => `${count} ${name}${count === 1 ? '' : 's'}`;

/** How much is selected across every selection, or undefined when nothing is. */
export const selectionText = ({ doc, selection }: EditorState) => {
  let characters = 0;
  let lines = 0;
  let lastLine = 0;

  for (const { from, to, empty } of selection.ranges) {
    if (empty) continue;

    // A line it only ends at the start of isn't selected, and two on a line count that line once.
    const last = doc.lineAt(doc.lineAt(to).from === to ? to - 1 : to).number;

    lines += Math.max(last - Math.max(doc.lineAt(from).number, lastLine + 1) + 1, 0);
    lastLine = Math.max(lastLine, last);
    characters += to - from;
  }

  return characters ? `${counted(lines, 'line')}, ${counted(characters, 'char')}` : undefined;
};
