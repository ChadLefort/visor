import { closeBracketsKeymap } from '@codemirror/autocomplete';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentLess,
  indentMore,
  indentWithTab,
  toggleComment,
} from '@codemirror/commands';
import { foldKeymap, LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { gotoLine, highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { Annotation, Compartment, EditorState, type Extension, type Text } from '@codemirror/state';
import {
  type BlockInfo,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  rectangularSelection,
  type ViewUpdate,
} from '@codemirror/view';
import { getFiletypeFromFileName } from '@pierre/diffs';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import { runCommand } from '@visor/ui/commands/registry';
import { VIM_ATTRIBUTE } from '@visor/ui/vim/dom';

import { isBundledLanguage } from '../code-view/highlight-language';
import { commentPlaces } from '../comments/comments';
import { threadGutter } from '../comments/thread-markers';
import { gitChanges } from '../git/markers';
import { reviewField } from '../review/field';
import { EXPAND_SELECTION, SHRINK_SELECTION } from '../tab-commands';
import { fileEditorVim } from '../vim/file-editor-vim';
import { isInserting, vimHistory } from '../vim/setup';
import { findBar, gotoLineField, openGotoLine } from './bars/extensions';
import { editorBasics } from './basics';
import { fileSyntax, type SyntaxSeed } from './file-syntax';
import { folding, rowOf, rowsBetween } from './folds';
import { indentGuideLines } from './guides';
import { commentDrag, dragCommentLines, type DragInput } from './gutter';
import { subscribeLanguageSettings } from './language-settings';
import { wrapsIn } from './per-language';
import { cursorPlace } from './status';
import { followViewPreference, viewPreference } from './view-preferences';
import './assets/dialogs.css';

// The bars draw with the finder's fields and toggles.
import '../finder/assets/finder.css';
import '../finder/assets/replace.css';

const syntaxCompartment = new Compartment();
const vimCompartment = new Compartment();
const historyCompartment = new Compartment();
const readOnlyCompartment = new Compartment();

/** A change that came from the disk, which even a read-only file has to show. */
export const fromDisk = Annotation.define<boolean>();

/** An edit made in the other pane showing this file. */
export const fromTwin = Annotation.define<boolean>();

/**
 * With editing off the file can still be read, selected, yanked and commented on. Vim's operators
 * write to the document directly, so read-only alone wouldn't stop `dd`. On a touch screen it also
 * isn't editable, so tapping to read doesn't bring up the keyboard.
 */
const readOnlyMode = (readOnly: boolean): Extension =>
  readOnly
    ? [
        EditorState.readOnly.of(true),
        EditorState.changeFilter.of((transaction) => Boolean(transaction.annotation(fromDisk))),
        window.matchMedia('(pointer: coarse)').matches ? EditorView.editable.of(false) : [],
      ]
    : [];

const languageCompartment = new Compartment();
const lspCompartment = new Compartment();
const copilotCompartment = new Compartment();

export const applyReadOnly = (readOnly: boolean) =>
  readOnlyCompartment.reconfigure(readOnlyMode(readOnly));

export const lspFeatures = (extension: Extension) => lspCompartment.reconfigure(extension);

export const copilotFeatures = (extension: Extension) => copilotCompartment.reconfigure(extension);

export const wakeOnEdit = (wake: () => void) =>
  EditorView.updateListener.of((update) => {
    if (update.docChanged && !update.transactions.every((tr) => tr.annotation(fromDisk))) wake();
  });

// The close button of CodeMirror's dialogs, said as the app says it.
const dialogPhrases = EditorState.phrases.of({ close: 'Close' });

const PLUS = {
  content: '"+"',
  position: 'absolute',
  top: '0',
  bottom: '0',
  right: '-6px',
  zIndex: '1',
  width: '23px',
  borderRadius: 'var(--radius-xs)',
  backgroundColor: 'var(--info)',
  color: 'var(--on-accent)',
  fontWeight: '600',
  lineHeight: '23px',
  textAlign: 'center',
};

const editorTheme = EditorView.theme({
  '&': {
    flex: '1',
    minHeight: '0',
    height: '100%',
    backgroundColor: 'var(--panel)',
    color: 'var(--file-editor-fg, var(--text))',
    fontSize: 'var(--text-sm)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '23px', overflow: 'auto' },
  // Room for the plus beside the number, which reaches a little past the gutter.
  '.cm-gutter.cm-lineNumbers': { overflow: 'visible' },
  // A finger starting on a number drags over the lines rather than scrolling them.
  '.cm-lineNumbers .cm-gutterElement': {
    position: 'relative',
    padding: '0 16px 0 5px',
    cursor: 'pointer',
    touchAction: 'none',
    WebkitTouchCallout: 'none',
  },
  // The plus a diff's gutter has, just past the number it would comment on. A finger's shows only
  // while it's down, since a touch screen's hover stays behind after it lifts.
  '@media (hover: hover)': {
    '.cm-lineNumbers .cm-gutterElement:hover::after': PLUS,
  },
  '.cm-lineNumbers .cm-gutterElement.cm-comment-drag-touched::after': PLUS,
  '.cm-comment-drag': {
    backgroundColor: 'color-mix(in srgb, var(--orange) 25%, var(--panel-solid))',
  },
  '.cm-gutterElement.cm-comment-drag-number': {
    backgroundColor: 'color-mix(in srgb, var(--orange) 35%, var(--panel-solid))',
    color: 'var(--text)',
  },
  // A thread's marker, for an app that draws its comments itself: the whole cell takes the tap.
  '.cm-thread-gutter .cm-gutterElement': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '16px',
    cursor: 'pointer',
  },
  '.cm-thread-marker': {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    backgroundColor: 'var(--accent)',
  },
  '.cm-thread-marker-resolved': {
    backgroundColor: 'transparent',
    boxShadow: 'inset 0 0 0 1.5px var(--dim)',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--panel)',
    color: 'var(--dim)',
    border: '0',
  },
  '.cm-activeLine, .cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--text) 5%, transparent)',
  },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
    { backgroundColor: 'color-mix(in srgb, var(--accent) 30%, transparent)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--vim-mode-color, var(--text))' },
  '.cm-activeLineGutter': { color: 'var(--vim-mode-color, var(--text))' },
  '& .cm-vimCursorLayer .cm-fat-cursor': {
    background: 'var(--vim-mode-color, var(--accent))',
    color: 'var(--on-accent)',
  },
  '&:not(.cm-focused) .cm-vimCursorLayer .cm-fat-cursor': { visibility: 'hidden' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
    backgroundColor: 'color-mix(in srgb, var(--text) 16%, transparent)',
    outline: 'none',
  },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--text) 10%, transparent)' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--yellow) 28%, transparent)' },
  '.cm-panels': { backgroundColor: 'var(--sidebar)', color: 'var(--text)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border-subtle)' },
  // Solid, unlike the panel: code passes right behind these, and would show through a see-through
  // window's.
  '.cm-tooltip': {
    backgroundColor: 'var(--panel-solid)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-md)',
    boxShadow: 'var(--shadow-popover)',
    color: 'var(--text)',
  },
  '.cm-tooltip.cm-tooltip-lint': {
    maxWidth: 'min(640px, 80cqw)',
    padding: 'var(--space-2) var(--space-3)',
    fontFamily: 'var(--mono)',
    fontSize: 'var(--text-sm)',
  },
  '.cm-diagnostic': { padding: '0', border: '0' },
  '.cm-lintRange-error': {
    backgroundImage: 'none',
    textDecoration: 'underline wavy var(--danger)',
    textUnderlineOffset: '3px',
  },
  '.cm-lintRange-warning': {
    backgroundImage: 'none',
    textDecoration: 'underline wavy var(--warning)',
    textUnderlineOffset: '3px',
  },
  '.cm-lintRange-info, .cm-lintRange-hint': {
    backgroundImage: 'none',
    textDecoration: 'underline dotted var(--muted)',
    textUnderlineOffset: '3px',
  },
});

export type JumpDirection = 'back' | 'forward';

/** What each open view does. Per view, since the state and its extensions outlive any one of them. */
export const viewHandlers = new WeakMap<
  EditorView,
  {
    update: (update: ViewUpdate) => void;
    /** Opens a comment on these lines, counting from one. */
    comment: (first: number, last: number) => void;
    walk: (direction: JumpDirection) => void;
    /** Shows these comment threads, in the app that draws them. */
    openThreads: (ids: readonly string[]) => void;
  }
>();

const walkKey = (key: string, direction: JumpDirection) => ({
  key,
  run: (view: EditorView) => {
    viewHandlers.get(view)?.walk(direction);

    return true;
  },
});

const reportUpdates = EditorView.updateListener.of((update) =>
  viewHandlers.get(update.view)?.update(update),
);

// Go to line opens Visor's bar in place of CodeMirror's dialog, on the same key.
const SHARED_KEYS = [
  ...historyKeymap,
  ...searchKeymap.filter(({ run }) => run !== gotoLine),
  { key: 'Mod-Alt-g', run: openGotoLine },
  ...foldKeymap,
];

// Without Mac's Emacs keys, which would edit the file from normal mode, and Tab indents only while
// inserting: elsewhere it moves on, as any other focus would.
const VIM_KEYS = [
  ...closeBracketsKeymap,
  ...defaultKeymap.filter(({ mac }) => !mac?.startsWith('Ctrl-')),
  ...SHARED_KEYS,
  {
    key: 'Tab',
    run: (view: EditorView) => isInserting() && indentMore(view),
    shift: (view: EditorView) => isInserting() && indentLess(view),
  },
];

const editingHistory = (vim: boolean): Extension => (vim ? vimHistory() : history());

const editingKeys = (vim: boolean): Extension =>
  vim
    ? [fileEditorVim(), keymap.of(VIM_KEYS)]
    : [
        // Vim has its own ways of doing this, and its normal mode expects one cursor.
        EditorState.allowMultipleSelections.of(true),
        rectangularSelection(),
        keymap.of([
          walkKey('Ctrl-o', 'back'),
          walkKey('Ctrl-i', 'forward'),
          { key: 'Alt-o', run: () => runCommand(EXPAND_SELECTION) },
          { key: 'Alt-i', run: () => runCommand(SHRINK_SELECTION) },
          ...closeBracketsKeymap,
          // The default keymap's Mod-/ is only ⌘/ on a Mac.
          { key: 'Ctrl-/', run: toggleComment },
          ...defaultKeymap,
          ...SHARED_KEYS,
          indentWithTab,
        ]),
      ];

export const languageOf = (path: string) => {
  const language = getFiletypeFromFileName(path);

  return isBundledLanguage(language) ? language : 'text';
};

type FileStateOptions = {
  path: string;
  text: string;
  /** The lines already made from the text, which a big file doesn't split twice. */
  doc?: Text;
  theme: SyntaxTheme;
  vim: boolean;
  readOnly: boolean;
  /** Too big for Shiki's worker, which would have the whole file to color each time. */
  plain?: boolean;
  /** The text's colors from the server, so it opens in them. */
  seed?: SyntaxSeed;
};

const dragEndedViews = new WeakSet<EditorView>();

const startDrag = (view: EditorView, line: BlockInfo, input: DragInput) => {
  dragEndedViews.delete(view);
  dragCommentLines(
    view,
    view.state.doc.lineAt(line.from).number,
    input,
    (first, last) => {
      // The click that comes after this drag has already been answered.
      dragEndedViews.add(view);
      viewHandlers.get(view)?.comment(first, last);
    },
    () => {
      dragEndedViews.add(view);
    },
  );
};

const numberClicks = {
  mousedown: (view: EditorView, line: BlockInfo, event: Event) => {
    if ((event as MouseEvent).button !== 0) return false;

    event.preventDefault();
    startDrag(view, line, { mouse: true });

    return true;
  },
  // A finger, which the line numbers keep from scrolling. Handled, the touch sends no mouse events
  // or click after it.
  touchstart: (view: EditorView, line: BlockInfo, event: Event) => {
    const touch =
      event instanceof TouchEvent && event.touches.length === 1 && event.changedTouches[0];

    if (!touch) return false;

    startDrag(view, line, { touch: touch.identifier });

    return true;
  },
  click: (view: EditorView, line: BlockInfo) => {
    if (!dragEndedViews.delete(view)) {
      const { number } = view.state.doc.lineAt(line.from);

      viewHandlers.get(view)?.comment(number, number);
    }

    return true;
  },
};

// LazyVim's: the cursor's line keeps its own number, and each other counts what moves there. The
// active line's highlight is what redraws the numbers as the cursor moves.
const relativeLineNumber = (line: number, state: EditorState) => {
  // Also asked for the widest number there could be, past the end, which sizes the gutter.
  if (line > state.doc.lines) return String(line);

  const cursor = rowOf(state, cursorPlace(state).line).first;

  return String(line === cursor ? line : rowsBetween(state, line, cursor));
};

const VIEW_OPTIONS = [
  {
    compartment: new Compartment(),
    preference: 'wordWrap' as const,
    on: EditorView.lineWrapping,
    off: [],
  },
  {
    compartment: new Compartment(),
    preference: 'relativeNumbers' as const,
    on: lineNumbers({ domEventHandlers: numberClicks, formatNumber: relativeLineNumber }),
    off: lineNumbers({ domEventHandlers: numberClicks }),
  },
  {
    compartment: new Compartment(),
    preference: 'indentGuides' as const,
    on: indentGuideLines,
    off: [],
  },
];

// Wrapping can differ by language, and the rest are the same for every file.
const chosenOption = ({ preference, on, off }: (typeof VIEW_OPTIONS)[number], path: string) => {
  const chosen = preference === 'wordWrap' ? wrapsIn(path) : viewPreference(preference);

  return chosen ? on : off;
};

/** Keeps an editor showing what Settings say, including one kept from before they changed. */
export const followViewOptions = (view: EditorView, path: string) => {
  const apply = () => {
    const effects = VIEW_OPTIONS.filter(
      (option) => option.compartment.get(view.state) !== chosenOption(option, path),
    ).map((option) => option.compartment.reconfigure(chosenOption(option, path)));

    if (effects.length) view.dispatch({ effects });
  };

  apply();

  const stops = [
    ...VIEW_OPTIONS.map(({ preference }) => followViewPreference(preference, apply)),
    subscribeLanguageSettings(apply),
  ];

  return () => {
    for (const stop of stops) stop();
  };
};

export const editingMode = (vim: boolean) => [
  vimCompartment.reconfigure(editingKeys(vim)),
  historyCompartment.reconfigure(editingHistory(vim)),
];

/** Starts undo over, which taking the history out and putting it back in does. */
export const resetHistory = (view: EditorView, vim: boolean) => {
  view.dispatch({ effects: historyCompartment.reconfigure([]) });
  view.dispatch({ effects: historyCompartment.reconfigure(editingHistory(vim)) });
};

export const showSyntax = (path: string, theme: SyntaxTheme) =>
  syntaxCompartment.reconfigure(fileSyntax({ language: languageOf(path), theme }));

export const fileEditorState = ({
  path,
  text,
  doc,
  theme,
  vim,
  readOnly,
  plain,
  seed,
}: FileStateOptions) =>
  EditorState.create({
    doc: doc ?? text,
    extensions: [
      // First, so its normal mode sees keys before anything that would type them.
      vimCompartment.of(editingKeys(vim)),
      historyCompartment.of(editingHistory(vim)),
      readOnlyCompartment.of(readOnlyMode(readOnly)),
      commentPlaces,
      commentDrag,
      folding,
      VIEW_OPTIONS.map((option) => option.compartment.of(chosenOption(option, path))),
      gitChanges,
      reviewField,
      highlightActiveLine(),
      highlightActiveLineGutter(),
      drawSelection(),
      dropCursor(),
      editorBasics(path, text),
      search({ top: true, createPanel: findBar }),
      gotoLineField,
      dialogPhrases,
      highlightSelectionMatches(),
      languageCompartment.of([]),
      lspCompartment.of([]),
      copilotCompartment.of([]),
      syntaxCompartment.of(plain ? [] : fileSyntax({ language: languageOf(path), theme }, seed)),
      threadGutter((view, ids) => viewHandlers.get(view)?.openThreads(ids)),
      editorTheme,
      reportUpdates,
      // Where a pane key into the code lands, as on the file itself rather than its tabs.
      EditorView.contentAttributes.of({
        'aria-label': `Contents of ${path}`,
        [VIM_ATTRIBUTE.paneFocus]: '',
      }),
    ],
  });

/** Indenting and bracket matching for the file's language. Shiki alone does its colors. */
export const loadLanguage = async (view: EditorView, path: string) => {
  const description = LanguageDescription.matchFilename(languages, path);
  // Without it the file still edits and colors; it only loses smart indenting and bracket matching.
  const support = await description?.load().catch(() => undefined);

  if (support && view.dom.isConnected)
    view.dispatch({ effects: languageCompartment.reconfigure(support) });
};
