import { StateEffect, StateField } from '@codemirror/state';
import { EditorView, showTooltip, type Tooltip } from '@codemirror/view';

const setBox = StateEffect.define<Tooltip | null>();

const box = StateField.define<Tooltip | null>({
  create: () => null,
  update: (tip, transaction) => {
    const set = transaction.effects.find((effect) => effect.is(setBox));

    if (set?.is(setBox)) return set.value;

    return transaction.docChanged ? null : tip;
  },
  provide: (field) => showTooltip.from(field),
});

const renameTheme = EditorView.theme({
  '.cm-rename-box': { padding: 'var(--space-1)' },
  '.cm-rename-box input': {
    display: 'block',
    width: '100%',
    boxSizing: 'border-box',
    padding: '2px var(--space-2)',
    border: '0',
    borderRadius: 'var(--radius-sm)',
    outline: 'var(--focus-ring)',
    outlineOffset: 'var(--focus-ring-offset)',
    backgroundColor: 'transparent',
    color: 'var(--file-editor-fg, var(--text))',
    fontFamily: 'var(--mono)',
    fontSize: 'var(--text-sm)',
  },
  '.cm-rename-hint': {
    padding: '2px var(--space-2) 0',
    color: 'var(--dim)',
    fontSize: 'var(--text-xs)',
  },
});

export const renameBox = [box, renameTheme];

type RenameBoxOptions = { name: string; pos: number; onRename: (name: string) => void };

/** A box for the new name right above the word, as VS Code has. Esc or clicking away cancels. */
export const openRenameBox = (view: EditorView, { name, pos, onRename }: RenameBoxOptions) => {
  const dom = document.createElement('div');
  const input = dom.appendChild(document.createElement('input'));
  const hint = dom.appendChild(document.createElement('div'));
  let open = true;

  const close = () => {
    open = false;
    view.dispatch({ effects: setBox.of(null) });
  };

  dom.className = 'cm-rename-box';
  hint.className = 'cm-rename-hint';
  hint.textContent = 'Enter to rename, Esc to cancel';
  input.value = name;
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', `Rename ${name}`);
  input.size = Math.max(name.length + 8, 24);

  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;

    // Neither should reach Vim or the Code view, where Esc would leave.
    event.preventDefault();
    event.stopPropagation();

    const next = input.value.trim();

    close();
    view.focus();

    if (event.key === 'Enter' && next && next !== name) onRename(next);
  });

  // After the update that moved focus, and only if this box is still the one open.
  input.addEventListener('blur', () => {
    queueMicrotask(() => {
      if (open && view.dom.isConnected) close();
    });
  });

  view.dispatch({
    effects: setBox.of({
      pos,
      above: true,
      create: () => ({
        dom,
        offset: { x: -8, y: 4 },
        mount: () => {
          input.focus();
          input.select();
        },
      }),
    }),
  });
};
