import { getIndentUnit } from '@codemirror/language';
import { countColumn } from '@codemirror/state';
import type { EditorState, Line } from '@codemirror/state';

const BLANK_REACH = 50;

const columnsOf = (text: string, tabSize: number) => {
  const start = text.search(/\S/);

  return start < 0 ? undefined : countColumn(text.slice(0, start), tabSize);
};

const nearestColumns = ({ doc, tabSize }: EditorState, line: number, step: 1 | -1) => {
  for (let at = line + step, left = BLANK_REACH; left > 0; at += step, left -= 1) {
    if (at < 1 || at > doc.lines) return 0;

    const columns = columnsOf(doc.line(at).text, tabSize);

    if (columns !== undefined) return columns;
  }

  return 0;
};

export const guidesOn = (state: EditorState, line: Line) => {
  const columns =
    columnsOf(line.text, state.tabSize) ??
    Math.min(nearestColumns(state, line.number, -1), nearestColumns(state, line.number, 1));

  return Math.floor(columns / getIndentUnit(state));
};
