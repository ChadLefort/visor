// Plain-text edits for the task description editor. Each returns the new text and selection.

import type { EditorView } from '@codemirror/view';

export type Edit = { text: string; start: number; end: number };

const lineStart = (text: string, index: number) => text.lastIndexOf('\n', index - 1) + 1;

const lineEnd = (text: string, index: number) => {
  const end = text.indexOf('\n', index);

  return end < 0 ? text.length : end;
};

/** Wraps the selection, or a placeholder when nothing is selected, in `before` and `after`. */
export const wrapSelection = (
  { text, start, end }: Edit,
  before: string,
  after = before,
  placeholder = 'text',
): Edit => {
  const selected = text.slice(start, end);

  if (
    selected &&
    text.slice(start - before.length, start) === before &&
    text.slice(end, end + after.length) === after
  )
    return {
      text: text.slice(0, start - before.length) + selected + text.slice(end + after.length),
      start: start - before.length,
      end: end - before.length,
    };

  const inner = selected || placeholder;

  return {
    text: text.slice(0, start) + before + inner + after + text.slice(end),
    start: start + before.length,
    end: start + before.length + inner.length,
  };
};

/** Toggles a prefix such as `- ` or `> ` on every selected line. */
export const prefixLines = (
  { text, start, end }: Edit,
  prefix: string | ((index: number) => string),
): Edit => {
  const first = lineStart(text, start);
  const last = lineEnd(text, end);
  const lines = text.slice(first, last).split('\n');
  const marker = (index: number) => (typeof prefix === 'string' ? prefix : prefix(index));
  const remove = lines.every((line, index) => line.startsWith(marker(index)));

  const next = lines
    .map((line, index) => (remove ? line.slice(marker(index).length) : `${marker(index)}${line}`))
    .join('\n');

  return {
    text: text.slice(0, first) + next + text.slice(last),
    start: first,
    end: first + next.length,
  };
};

export const insertText = ({ text, start, end }: Edit, insert: string): Edit => ({
  text: text.slice(0, start) + insert + text.slice(end),
  start: start + insert.length,
  end: start + insert.length,
});

export const editOf = (view: EditorView): Edit => {
  const { from, to } = view.state.selection.main;

  return { text: view.state.doc.toString(), start: from, end: to };
};

// Only what changed, so the cursor and Vim's marks elsewhere stay put.
const changeFor = (before: string, after: string) => {
  let from = 0;

  while (from < before.length && before[from] === after[from]) from += 1;

  let end = 0;

  while (
    end < before.length - from &&
    end < after.length - from &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end += 1;

  return { from, to: before.length - end, insert: after.slice(from, after.length - end) };
};

/** Puts an edit's text and selection in the editor, as one step to undo. */
export const applyEdit = (view: EditorView, edit: Edit) => {
  view.dispatch({
    changes: changeFor(view.state.doc.toString(), edit.text),
    selection: { anchor: edit.start, head: edit.end },
    scrollIntoView: true,
    userEvent: 'input',
  });
  view.focus();
};
