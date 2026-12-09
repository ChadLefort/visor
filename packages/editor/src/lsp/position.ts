import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

export const offsetOf = (doc: Text, { line, character }: { line: number; character: number }) => {
  if (line >= doc.lines) return doc.length;

  const { from, length } = doc.line(line + 1);

  return from + Math.min(character, length);
};

export const stillAt = (view: EditorView, doc: Text, pos: number) =>
  view.dom.isConnected && view.state.doc === doc && view.state.selection.main.head === pos;

export const placeOf = (doc: Text, offset: number) => {
  const line = doc.lineAt(offset);

  return { line: line.number - 1, character: offset - line.from };
};
