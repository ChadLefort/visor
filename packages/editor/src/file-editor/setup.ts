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

import { isBundledLanguage } from '../code-view/highlight-language';
import { commentPlaces } from '../comments/comments';
import { gitChanges } from '../git/markers';
import { reviewField } from '../review/field';
import { EXPAND_SELECTION, SHRINK_SELECTION } from '../tab-commands';
import { fileEditorVim } from '../vim/file-editor-vim';
import { isInserting, vimHistory } from '../vim/setup';
import { findBar, gotoLineField, openGotoLine } from './bars/extensions';
import { editorBasics } from './basics';
import { fileSyntax } from './file-syntax';
import { folding, rowOf, rowsBetween } from './folds';
import { indentGuideLines } from './guides';
import { commentDrag, dragCommentLines } from './gutter';
import { subscribeLanguageSettings } from './language-settings';
import { wrapsIn } from './per-language';
import { followViewPreference, viewPreference } from './view-preferences';
import './assets/dialogs.css';

export const syntaxCompartment = new Compartment();
export const vimCompartment = new Compartment();
export const historyCompartment = new Compartment();
export const readOnlyCompartment = new Compartment();

/** A change that came from the disk, which even a read-only file has to show. */
export const fromDisk = Annotation.define<boolean>();

/** An edit made in the other pane showing this file. */
export const fromTwin = Annotation.define<boolean>();

/**
 * With editing off the file can still be read, selected, yanked and commented on. Vim's operators
 * write to the document directly, so read-only alone wouldn't stop `dd`. On a touch screen it also
 * isn't editable, so tapping to read doesn't bring up the keyboard.
 */
export const readOnlyMode = (readOnly: boolean): Extension =>
  readOnly
    ? [
        EditorState.readOnly.of(true),
        EditorState.changeFilter.of((transaction) => Boolean(transaction.annotation(fromDisk))),
        window.matchMedia('(pointer: coarse)').matches ? EditorView.editable.of(false) : [],
      ]
    : [];

const languageCompartment = new Compartment();
export const lspCompartment = new Compartment();
export const copilotCompartment = new Compartment();

// The close button of CodeMirror's dialogs, said as the app says it.
const dialogPhrases = EditorState.phrases.of({ close: 'Close' });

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
  '.cm-lineNumbers .cm-gutterElement': {
    position: 'relative',
    padding: '0 16px 0 5px',
    cursor: 'pointer',
  },
  // The plus a diff's gutter has, just past the number it would comment on.
  '.cm-lineNumbers .cm-gutterElement:hover::after': {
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
  },
  '.cm-comment-drag': {
    backgroundColor: 'color-mix(in srgb, var(--orange) 25%, var(--panel-solid))',
  },
  '.cm-gutterElement.cm-comment-drag-number': {
    backgroundColor: 'color-mix(in srgb, var(--orange) 35%, var(--panel-solid))',
    color: 'var(--text)',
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
  '.cm-tooltip .cm-lsp-documentation': {
    boxSizing: 'border-box',
    maxWidth: 'min(720px, 80cqw)',
    maxHeight: 'min(560px, 70vh)',
    overflow: 'auto',
    padding: 'var(--space-2) var(--space-3)',
    fontFamily: 'var(--sans)',
    fontSize: 'var(--text-sm)',
    lineHeight: '1.5',
  },
  '.cm-lsp-documentation > :first-child': { marginTop: '0' },
  '.cm-lsp-documentation > :last-child': { marginBottom: '0' },
  '.cm-lsp-documentation p': { margin: 'var(--space-1) 0' },
  '.cm-lsp-documentation pre': {
    margin: '0',
    color: 'var(--file-editor-fg, var(--text))',
    fontFamily: 'var(--mono)',
    lineHeight: '1.45',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  },
  // The signature on top, with what it says about itself below.
  '.cm-lsp-documentation pre + *': {
    marginTop: 'var(--space-2)',
    paddingTop: 'var(--space-2)',
    borderTop: '1px solid var(--border-subtle)',
  },
  '.cm-lsp-documentation code': { fontFamily: 'var(--mono)', fontSize: '0.95em' },
  '.cm-lsp-documentation a': { color: 'var(--accent)' },
  '.cm-tooltip .cm-lsp-signature': {
    maxWidth: 'min(640px, 80cqw)',
    padding: 'var(--space-1) var(--space-3)',
    color: 'var(--muted)',
    fontFamily: 'var(--mono)',
    fontSize: 'var(--text-sm)',
  },
  '.cm-tooltip .cm-lsp-signature + .cm-lsp-documentation': {
    paddingTop: '0',
  },
  '.cm-tooltip .cm-lsp-active-parameter': { color: 'var(--accent)', fontWeight: '600' },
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

export const editingHistory = (vim: boolean): Extension => (vim ? vimHistory() : history());

export const editingKeys = (vim: boolean): Extension =>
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
};

let dragEnded = false;

const numberClicks = {
  mousedown: (view: EditorView, line: BlockInfo, event: Event) => {
    if ((event as MouseEvent).button !== 0) return false;

    event.preventDefault();
    dragEnded = false;
    dragCommentLines(
      view,
      view.state.doc.lineAt(line.from).number,
      (first, last) => {
        // The click that comes after this drag has already been answered.
        dragEnded = true;
        viewHandlers.get(view)?.comment(first, last);
      },
      () => {
        dragEnded = true;
      },
    );

    return true;
  },
  click: (view: EditorView, line: BlockInfo) => {
    if (!dragEnded) {
      const { number } = view.state.doc.lineAt(line.from);

      viewHandlers.get(view)?.comment(number, number);
    }

    dragEnded = false;

    return true;
  },
};

// LazyVim's: the cursor's line keeps its own number, and each other counts what moves there. The
// active line's highlight is what redraws the numbers as the cursor moves.
const relativeLineNumber = (line: number, state: EditorState) => {
  // Also asked for the widest number there could be, past the end, which sizes the gutter.
  if (line > state.doc.lines) return String(line);

  const cursor = rowOf(state, state.doc.lineAt(state.selection.main.head).number).first;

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

export const fileEditorState = ({
  path,
  text,
  doc,
  theme,
  vim,
  readOnly,
  plain,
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
      syntaxCompartment.of(plain ? [] : fileSyntax({ language: languageOf(path), theme })),
      editorTheme,
      reportUpdates,
      EditorView.contentAttributes.of({ 'aria-label': `Contents of ${path}` }),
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
