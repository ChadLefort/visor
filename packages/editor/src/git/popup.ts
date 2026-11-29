import { StateEffect, StateField } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView, showTooltip } from '@codemirror/view';
import type { Tooltip } from '@codemirror/view';
import type { CodeBlame } from '@visor/shared/code/code';
import { displayTime } from '@visor/ui/display-time';

import { colorCode } from '../file-editor/file-syntax';
import { docsBox, docsTheme } from '../lsp/docs-box';

const setPopup = StateEffect.define<Tooltip | null>();

const popup = StateField.define<Tooltip | null>({
  create: () => null,
  update: (open, transaction) => {
    const set = transaction.effects.find((effect) => effect.is(setPopup));

    if (set?.is(setPopup)) {
      return set.value;
    }

    return transaction.docChanged || transaction.selection ? null : open;
  },
  provide: (field) => showTooltip.from(field),
});

const closePopup = (view: EditorView) => {
  if (!view.state.field(popup)) {
    return false;
  }

  view.dispatch({ effects: setPopup.of(null) });

  return true;
};

export const gitPopup: Extension = [
  popup,
  // Tooltips float above everything, so one left behind would sit on top of a dialog.
  EditorView.domEventHandlers({
    blur: (_event, view) => closePopup(view),
    keydown: (event, view) => event.key === 'Escape' && closePopup(view),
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
    effects: setPopup.of({
      pos: view.state.selection.main.head,
      above: true,
      create: () => ({ dom }),
    }),
  });
};

export const showOldLines = async (view: EditorView, old: readonly string[]) => {
  const dom = popupBox();
  const pre = document.createElement('pre');
  const code = document.createElement('code');

  pre.append(code);
  dom.append(pre);

  const { doc, selection } = view.state;

  code.textContent = old.join('\n');
  await colorCode(view, code);

  if (view.dom.isConnected && view.state.doc === doc && view.state.selection.eq(selection)) {
    openAtCursor(view, dom);
  }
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
