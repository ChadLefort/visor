import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  moveCompletionSelection,
  startCompletion,
} from '@codemirror/autocomplete';
import { Prec } from '@codemirror/state';
import { EditorView, keymap, type Rect, ViewPlugin } from '@codemirror/view';
import { getCM } from '@replit/codemirror-vim';

const INFO_WIDTH = 720;
const INFO_MARGIN = 8;

// Wider than CodeMirror's 400 pixels, since a signature can be long. On whichever side has the
// room, level with the suggestion it's about, and kept on screen.
const positionInfo = (_view: EditorView, list: Rect, option: Rect, info: Rect, space: Rect) => {
  const right = space.right - list.right >= Math.min(INFO_WIDTH, list.left - space.left);
  const room = right ? space.right - list.right : list.left - space.left;

  const top =
    Math.max(space.top, Math.min(option.top, space.bottom - (info.bottom - info.top))) - list.top;

  return {
    style: `top: ${top}px; max-width: ${Math.min(INFO_WIDTH, room - INFO_MARGIN)}px`,
    class: `cm-completionInfo-${right ? 'right' : 'left'}`,
  };
};

const menuTheme = EditorView.theme({
  '.cm-tooltip.cm-tooltip-autocomplete.pi-completions': { overflow: 'visible' },
  '.cm-tooltip.pi-completions > ul': {
    minWidth: '260px',
    maxHeight: '260px',
    padding: 'var(--space-1)',
    fontFamily: 'var(--mono)',
    fontSize: 'var(--text-sm)',
  },
  '.cm-tooltip.pi-completions > ul > li': {
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--space-2)',
    padding: '2px var(--space-2)',
    borderRadius: 'var(--radius-sm)',
    lineHeight: '20px',
  },
  '.cm-tooltip.pi-completions > ul > li[aria-selected]': {
    backgroundColor: 'var(--surface-active)',
    color: 'var(--text)',
  },
  '.pi-completions .cm-completionIcon': {
    width: '16px',
    padding: '0',
    color: 'var(--dim)',
    textAlign: 'center',
    opacity: '1',
  },
  '.pi-completions .cm-completionMatchedText': {
    color: 'var(--accent)',
    textDecoration: 'none',
  },
  '.pi-completions .cm-completionDetail': {
    marginLeft: 'auto',
    paddingLeft: 'var(--space-4)',
    color: 'var(--dim)',
    fontStyle: 'normal',
    fontSize: 'var(--text-xs)',
  },
  '.cm-tooltip.cm-completionInfo': {
    padding: '0',
    margin: '0 var(--space-1)',
    backgroundColor: 'var(--panel-solid)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-md)',
    boxShadow: 'var(--shadow-popover)',
  },
});

const closeThenPassOn = (view: EditorView) => {
  closeCompletion(view);

  return false;
};

// Blink's keys, which LazyVim uses, and the usual arrows. Escape closes the menu without taking the
// key from Vim, so one press also leaves insert mode.
const menuKeys = Prec.highest(
  keymap.of([
    { key: 'Ctrl-n', run: moveCompletionSelection(true) },
    { key: 'Ctrl-p', run: moveCompletionSelection(false) },
    { key: 'ArrowDown', run: moveCompletionSelection(true) },
    { key: 'ArrowUp', run: moveCompletionSelection(false) },
    { key: 'PageDown', run: moveCompletionSelection(true, 'page') },
    { key: 'PageUp', run: moveCompletionSelection(false, 'page') },
    { key: 'Enter', run: acceptCompletion },
    { key: 'Tab', run: acceptCompletion },
    { key: 'Ctrl-y', run: acceptCompletion },
    { key: 'Ctrl-Space', run: startCompletion },
    { key: 'Ctrl-e', run: closeCompletion },
    { key: 'Escape', run: closeThenPassOn },
  ]),
);

// Vim can leave insert mode without an Escape, as jj does.
const closesWithInsertMode = ViewPlugin.define((view) => {
  const onMode = ({ mode }: { mode: string }) => {
    if (mode !== 'insert') closeCompletion(view);
  };

  const cm = getCM(view);

  cm?.on('vim-mode-change', onMode);

  return { destroy: () => cm?.off('vim-mode-change', onMode) };
});

/** The menu of suggestions, with the same keys and look wherever they come from. */
export const completionMenu = (config: NonNullable<Parameters<typeof autocompletion>[0]>) => [
  autocompletion({
    defaultKeymap: false,
    maxRenderedOptions: 50,
    tooltipClass: () => 'pi-completions',
    positionInfo,
    ...config,
  }),
  menuKeys,
  closesWithInsertMode,
  menuTheme,
];
