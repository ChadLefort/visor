import { type Extension, StateEffect, StateField } from '@codemirror/state';
import { EditorView, showTooltip, type Tooltip } from '@codemirror/view';
import type { CodeBlame } from '@visor/shared/code/code';
import { displayTime } from '@visor/ui/display-time';

import { colorCode } from '../file-editor/file-syntax';
import { docsBox, docsTheme } from '../lsp/docs-box';

const setPopup = StateEffect.define<Tooltip | null>();

// Like the hover on K, it goes away when anything moves.
const popup = StateField.define<Tooltip | null>({
  create: () => null,
  update: (open, transaction) => {
    const set = transaction.effects.find((effect) => effect.is(setPopup));

    if (set?.is(setPopup)) return set.value;

    return transaction.docChanged || transaction.selection ? null : open;
  },
  provide: (field) => showTooltip.from(field),
});

const closePopup = (view: EditorView) => {
  if (!view.state.field(popup)) return false;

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

/** HEAD's lines for a change, in the file's colors, at the cursor unless it moved meanwhile. */
export const showOldLines = async (view: EditorView, old: readonly string[]) => {
  const dom = popupBox();

  const code = dom
    .appendChild(document.createElement('pre'))
    .appendChild(document.createElement('code'));

  const { doc, selection } = view.state;

  code.textContent = old.join('\n');
  await colorCode(view, code);

  if (view.dom.isConnected && view.state.doc === doc && view.state.selection.eq(selection))
    openAtCursor(view, dom);
};

const SHORT_COMMIT = 8;

/** A line's commit at the cursor. All of it's from Git, so it only ever goes in as text. */
export const showBlame = (view: EditorView, { commit, author, date, subject }: CodeBlame) => {
  const dom = popupBox();
  const about = dom.appendChild(document.createElement('p'));
  const hash = about.appendChild(document.createElement('code'));

  about.className = 'cm-git-blame-line';
  hash.textContent = commit.slice(0, SHORT_COMMIT);
  about.append(` ${author}, ${displayTime(date)}`);
  dom.appendChild(document.createElement('p')).textContent = subject;
  openAtCursor(view, dom);
};
