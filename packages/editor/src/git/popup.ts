import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { CodeBlame } from '@visor/shared/code/code';
import { displayTime } from '@visor/shared/time/display-time';

import { colorCode } from '../file-editor/file-syntax';
import { docsBox, docsTheme } from '../lsp/docs-box';
import { closeOnMove, tooltipSlot } from '../lsp/tooltip-slot';

const popup = tooltipSlot(closeOnMove);

export const gitPopup: Extension = [
  popup.field,
  // Tooltips float above everything, so one left behind would sit on top of a dialog.
  EditorView.domEventHandlers({
    blur: (_event, view) => popup.close(view),
    keydown: (event, view) => event.key === 'Escape' && popup.close(view),
  }),
  docsTheme,
];

const popupBox = () => {
  const dom = docsBox();

  dom.classList.add('cm-git-popup');

  return dom;
};

// Inside its own element, since the box's padding is for what's within a tooltip.
const openAtCursor = (view: EditorView, box: HTMLElement) => {
  const dom = document.createElement('div');

  dom.append(box);
  view.dispatch({
    effects: popup.set.of({
      pos: view.state.selection.main.head,
      above: true,
      create: () => ({ dom }),
    }),
  });
};

export const showOldLines = (view: EditorView, old: readonly string[]) => {
  const dom = popupBox();
  const pre = document.createElement('pre');
  const code = document.createElement('code');

  pre.append(code);
  dom.append(pre);
  code.textContent = old.join('\n');
  openAtCursor(view, dom);
  void colorCode(view, code);
};

const SHORT_COMMIT = 8;

export const showBlame = (view: EditorView, { commit, author, date, subject }: CodeBlame) => {
  const dom = popupBox();
  const about = document.createElement('p');
  const hash = document.createElement('code');
  const title = document.createElement('p');

  about.className = 'cm-git-blame-line';
  hash.textContent = commit.slice(0, SHORT_COMMIT);
  about.append(hash, ` ${author}, ${displayTime(date)}`);
  title.textContent = subject;
  dom.append(about, title);
  openAtCursor(view, dom);
};
