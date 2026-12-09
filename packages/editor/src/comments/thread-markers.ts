import { gutter } from '@codemirror/view';
import type { BlockInfo, EditorView } from '@codemirror/view';

import { threadMarks, threadsAt } from './thread-marks';

export const threadGutter = (open: (view: EditorView, ids: readonly string[]) => void) => [
  threadMarks,
  gutter({
    class: 'cm-thread-gutter',
    markers: (view) => view.state.field(threadMarks),
    domEventHandlers: {
      click: (view: EditorView, line: BlockInfo) => {
        const ids = threadsAt(view, line.from);

        if (!ids.length) return false;

        open(view, ids);

        return true;
      },
    },
  }),
];
