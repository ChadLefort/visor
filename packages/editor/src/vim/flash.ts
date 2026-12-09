import { Prec, StateEffect } from '@codemirror/state';
import type { Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import { getCM, Vim } from '@replit/codemirror-vim';
import type { CodeMirror } from '@replit/codemirror-vim';

import { flashTargets } from './flash-targets';
import type { FlashTarget } from './flash-targets';
import { ownVimKey } from './own-keys';

type VimMotion = Parameters<typeof Vim.defineMotion>[1];

type Flash = { pattern: string; targets: readonly FlashTarget[] };

// oxlint-disable-next-line visor/comments
// Vim reads the keys after `s` as `<character>` commands behind a key nothing types, as surround
// does, so they stay in Vim's pipeline and Space isn't taken for the leader.
const FLASH_READ = ownVimKey('flash read');
const FLASH_CANCEL = ownVimKey('flash cancel');

// oxlint-disable-next-line visor/comments
// An effect holding undefined is dropped, so no flash is null.
const showFlash = StateEffect.define<Flash | null>();

const matchMark = Decoration.mark({ class: 'cm-flash-match' });

class LabelWidget extends WidgetType {
  constructor(readonly label: string) {
    super();
  }

  override eq(other: LabelWidget) {
    return other.label === this.label;
  }

  toDOM() {
    const anchor = document.createElement('span');
    const label = document.createElement('span');

    anchor.className = 'cm-flash-anchor';
    label.className = 'cm-flash-label';
    label.textContent = this.label;
    anchor.append(label);

    return anchor;
  }
}

const decorate = (targets: readonly FlashTarget[]) =>
  Decoration.set(
    targets.flatMap(({ from, to, label }): Range<Decoration>[] => [
      matchMark.range(from, to),
      ...(label ? [Decoration.widget({ widget: new LabelWidget(label), side: 1 }).range(to)] : []),
    ]),
    true,
  );

// oxlint-disable-next-line visor/comments
// In the view rather than the state, which is kept with a tab and would bring this back with it.
const flashView = ViewPlugin.define(
  () => {
    const plugin = {
      flash: null as Flash | null,
      decorations: Decoration.none,
      update: (update: ViewUpdate) => {
        for (const transaction of update.transactions) {
          for (const effect of transaction.effects) {
            if (effect.is(showFlash)) {
              plugin.flash = effect.value;
              plugin.decorations = decorate(effect.value?.targets ?? []);
            }
          }
        }

        if (!update.docChanged || !plugin.flash) return;

        const map = (at: number) => update.changes.mapPos(at);

        plugin.flash = {
          ...plugin.flash,
          targets: plugin.flash.targets.map((target) => ({
            ...target,
            from: map(target.from),
            to: map(target.to),
          })),
        };
        plugin.decorations = plugin.decorations.map(update.changes);
      },
    };

    return plugin;
  },
  {
    decorations: (plugin) => plugin.decorations,
    provide: (plugin) =>
      EditorView.editorAttributes.of((view) =>
        view.plugin(plugin)?.flash ? { class: 'cm-flash' } : null,
      ),
    eventHandlers: {
      // oxlint-disable-next-line visor/comments
      // Vim's own Esc would leave visual mode too, where flash only stops jumping.
      keydown(event, view) {
        const cm = getCM(view);
        const vim = cm?.state.vim;

        if (!this.flash || !cm || !vim || Vim.vimKeyFromEvent(event, vim) !== '<Esc>') return false;

        event.preventDefault();
        Vim.handleKey(cm, FLASH_CANCEL, 'user');

        return true;
      },
    },
  },
);

const flashOf = (view: EditorView) => view.plugin(flashView)?.flash;

// oxlint-disable-next-line visor/comments
// Only what's on screen. CodeMirror draws a margin past the edges, and skips folded lines.
const onScreen = (view: EditorView) => {
  const edges = view.scrollDOM.getBoundingClientRect();
  const top = view.lineBlockAtHeight(Math.max(edges.top, 0) - view.documentTop).from;
  const bottom = view.lineBlockAtHeight(Math.min(edges.bottom, innerHeight) - view.documentTop).to;

  return view.visibleRanges.flatMap(({ from, to }) =>
    to < top || from > bottom ? [] : [{ from: Math.max(from, top), to: Math.min(to, bottom) }],
  );
};

const show = (view: EditorView, flash: Flash | null) =>
  view.dispatch({ effects: showFlash.of(flash) });

const waitForKey = (cm: CodeMirror) => cm.state.vim?.inputState.keyBuffer.push(FLASH_READ);

const targetsFor = (view: EditorView, pattern: string) =>
  flashTargets(view.state.doc, onScreen(view), pattern, view.state.selection.main.head);

const wait = (cm: CodeMirror, flash: Flash) => {
  show(cm.cm6, flash);
  waitForKey(cm);
};

// oxlint-disable-next-line visor/comments
// Vim drops a waiting key without asking on Esc or a key that types nothing, so flash ends with it.
const followVim = (cm: CodeMirror) => {
  const view = cm.cm6;

  const check = () =>
    queueMicrotask(() => {
      if (cm.state.vim?.inputState.keyBuffer[0] === FLASH_READ) return;

      if (flashOf(view)) show(view, null);

      cm.off('vim-command-done', check);
      view.contentDOM.removeEventListener('blur', cancel);
    });

  const cancel = () => {
    if (flashOf(view)) Vim.handleKey(cm, FLASH_CANCEL, 'user');
  };

  cm.on('vim-command-done', check);
  view.contentDOM.addEventListener('blur', cancel);
};

const start = (cm: CodeMirror) => {
  wait(cm, { pattern: '', targets: [] });
  followVim(cm);
};

const end = (cm: CodeMirror) => {
  show(cm.cm6, null);

  return undefined;
};

const step: VimMotion = (cm: CodeMirror, _head, { selectedCharacter }) => {
  const flash = flashOf(cm.cm6);

  if (!flash || !selectedCharacter || selectedCharacter === FLASH_CANCEL) return end(cm);

  const chosen =
    selectedCharacter === '\n'
      ? flash.targets[0]
      : flash.targets.find(({ label }) => label === selectedCharacter);

  if (chosen) {
    end(cm);

    return cm.posFromIndex(chosen.from);
  }

  if (selectedCharacter === '\n') return end(cm);

  const pattern = flash.pattern + selectedCharacter;
  const targets = targetsFor(cm.cm6, pattern);

  if (!targets.length) return end(cm);

  wait(cm, { pattern, targets });

  return undefined;
};

const back: VimMotion = (cm: CodeMirror) => {
  const flash = flashOf(cm.cm6);

  if (!flash) return undefined;

  const pattern = flash.pattern.slice(0, -1);

  wait(cm, { pattern, targets: targetsFor(cm.cm6, pattern) });

  return undefined;
};

export const defineFlashKeys = () => {
  Vim.defineAction('flashStart', start);
  Vim.defineMotion('flashStep', step);
  Vim.defineMotion('flashBack', back);

  for (const context of ['normal', 'visual']) {
    Vim.mapCommand('s', 'action', 'flashStart', {}, { context });
  }

  Vim.mapCommand(`${FLASH_READ}<character>`, 'motion', 'flashStep', { toJumplist: true }, {});
  Vim.mapCommand(`${FLASH_READ}<BS>`, 'motion', 'flashBack', {}, {});
};

export const flash = [
  Prec.high(flashView),
  EditorView.baseTheme({
    '&.cm-flash .cm-line, &.cm-flash .cm-line *': { color: 'var(--dim)' },
    '&.cm-flash .cm-flash-match, &.cm-flash .cm-flash-match *': {
      color: 'var(--text)',
      backgroundColor: 'color-mix(in srgb, var(--blue) 35%, transparent)',
    },
    '.cm-flash-anchor': { position: 'relative' },
    '&.cm-flash .cm-flash-label': {
      position: 'absolute',
      inset: '0 auto 0 0',
      display: 'flex',
      alignItems: 'center',
      color: 'var(--bg)',
      backgroundColor: 'var(--red)',
      fontWeight: 'bold',
    },
  }),
];
