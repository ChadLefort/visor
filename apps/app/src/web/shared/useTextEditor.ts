import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- Both callers already load CodeMirror.
import { Annotation, Compartment, EditorState, Prec } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- Both callers already load CodeMirror.
import {
  drawSelection,
  EditorView,
  keymap,
  placeholder as placeholderText,
} from '@codemirror/view';
import type { KeyBinding } from '@codemirror/view';
import { paneKeys } from '@visor/editor/keys/pane-keys';
import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { lengthLimit } from './length-limit';

const fromProps = Annotation.define<boolean>();

const unspelledTheme = EditorView.baseTheme({
  '.cm-placeholder-text::before': { content: 'attr(data-placeholder)' },
});

// oxlint-disable-next-line visor/comments
// Chromium spellchecks placeholder text inside the editor despite spellcheck=false; generated content it skips.
const unspelled = (text: string) => [
  placeholderText(() => {
    const span = document.createElement('span');

    span.className = 'cm-placeholder-text';
    span.dataset.placeholder = text;

    return span;
  }),
  unspelledTheme,
  EditorView.contentAttributes.of({ 'aria-placeholder': text }),
];

const sameAttributes = (a: Record<string, string>, b: Record<string, string>) => {
  if (a === b) return true;

  const keys = Object.keys(a);

  if (keys.length !== Object.keys(b).length) return false;

  for (const key of keys) {
    if (a[key] !== b[key]) return false;
  }

  return true;
};

type TextEditorOptions = {
  value: string;
  onChange: (value: string) => void;
  isDisabled?: boolean;
  maxLength: number;
  placeholder?: string;
  attributes: Record<string, string>;
  vim?: Extension;
  viewRef: RefObject<EditorView | null>;
  keyBindings: (defaults: readonly KeyBinding[]) => readonly KeyBinding[];
  extensions: Extension;
  onKeyDown: (event: KeyboardEvent, view: EditorView) => boolean;
  onPaste: (event: ClipboardEvent) => boolean;
  onDrop: (event: DragEvent) => boolean;
  onBlur?: (view: EditorView) => void;
  onUpdate?: (view: EditorView) => void;
  onTextInput?: (text: string, empty: boolean) => boolean;
};

type Settings = Record<'editable' | 'attributes' | 'placeholder' | 'vim', Compartment>;

type Latest = RefObject<TextEditorOptions>;

// Mac's Emacs keys would edit in normal mode. Vim supplies its own undo and goes first.
const editingFor = ({ vim, keyBindings }: TextEditorOptions) => [
  vim ?? history(),
  keymap.of([
    ...historyKeymap,
    ...keyBindings(
      vim ? defaultKeymap.filter(({ mac }) => !mac?.startsWith('Ctrl-')) : defaultKeymap,
    ),
  ]),
];

const extensionsFor = (settings: Settings, latest: Latest, reportedRef: RefObject<string[]>) => [
  paneKeys,
  settings.vim.of(editingFor(latest.current)),
  drawSelection(),
  EditorView.lineWrapping,
  // Vim requests a cursor scroll on mount even without focus.
  EditorView.scrollHandler.of((view) => !view.hasFocus),
  latest.current.extensions,
  settings.editable.of(EditorView.editable.of(!latest.current.isDisabled)),
  settings.attributes.of(EditorView.contentAttributes.of(latest.current.attributes)),
  settings.placeholder.of(latest.current.placeholder ? unspelled(latest.current.placeholder) : []),
  lengthLimit(() => latest.current.maxLength, fromProps),
  Prec.highest(
    EditorView.domEventHandlers({
      keydown: (event, view) => latest.current.onKeyDown(event, view),
      paste: (event) => latest.current.onPaste(event),
      drop: (event) => latest.current.onDrop(event),
      blur: (_event, view) => latest.current.onBlur?.(view),
    }),
  ),
  EditorView.inputHandler.of(
    (view, _from, _to, text) =>
      latest.current.onTextInput?.(text, view.state.doc.length === 0) ?? false,
  ),
  EditorView.updateListener.of((update) => {
    if (
      update.docChanged &&
      !update.transactions.some((transaction) => transaction.annotation(fromProps))
    ) {
      const text = update.state.doc.toString();

      reportedRef.current.push(text);
      latest.current.onChange(text);
    }

    if (update.docChanged || update.selectionSet) latest.current.onUpdate?.(update.view);
  }),
];

// A delayed React echo isn't an outside edit. Real outside values land with the caret at the end.
const useOutsideValue = (
  view: RefObject<EditorView | null>,
  value: string,
  reportedRef: RefObject<string[]>,
) =>
  useLayoutEffect(() => {
    const echoed = reportedRef.current.indexOf(value);

    if (echoed >= 0) {
      reportedRef.current.splice(0, echoed + 1);

      return;
    }

    reportedRef.current = [];

    const editor = view.current;

    if (!editor || editor.state.doc.toString() === value) return;

    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: value },
      selection: { anchor: value.length },
      annotations: fromProps.of(true),
    });
  }, [view, value, reportedRef]);

// Slotted diff comments need their own document's focus, rather than the diff's shadow root.
const rootOf = (node: HTMLElement) => {
  const root = node.getRootNode();

  return root instanceof ShadowRoot || root instanceof Document ? root : document;
};

type AppliedEditorOptions = {
  view: EditorView;
  isDisabled: boolean | undefined;
  attributes: Record<string, string>;
  placeholder: string | undefined;
};

const syncEditorOptions = (
  editor: EditorView,
  settings: Settings,
  previous: AppliedEditorOptions | null,
  next: Omit<AppliedEditorOptions, 'view'>,
): AppliedEditorOptions => {
  if (
    previous?.view === editor &&
    previous.isDisabled === next.isDisabled &&
    previous.placeholder === next.placeholder &&
    sameAttributes(previous.attributes, next.attributes)
  ) {
    return previous;
  }

  const effects = [];

  if (previous?.view !== editor || previous.isDisabled !== next.isDisabled) {
    effects.push(settings.editable.reconfigure(EditorView.editable.of(!next.isDisabled)));
  }

  if (previous?.view !== editor || !sameAttributes(previous.attributes, next.attributes)) {
    effects.push(settings.attributes.reconfigure(EditorView.contentAttributes.of(next.attributes)));
  }

  if (previous?.view !== editor || previous.placeholder !== next.placeholder) {
    effects.push(
      settings.placeholder.reconfigure(next.placeholder ? unspelled(next.placeholder) : []),
    );
  }

  if (effects.length > 0) editor.dispatch({ effects });

  return { view: editor, ...next };
};

export const useTextEditor = (options: TextEditorOptions) => {
  const { viewRef, value, vim, keyBindings, isDisabled, attributes, placeholder } = options;
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(options);
  const reportedRef = useRef<string[]>([]);

  const [settings] = useState<Settings>(() => ({
    editable: new Compartment(),
    attributes: new Compartment(),
    placeholder: new Compartment(),
    vim: new Compartment(),
  }));

  useLayoutEffect(() => {
    latest.current = options;
  });

  const appliedVim = useRef<{
    view: EditorView;
    vim: Extension | undefined;
    keyBindings: TextEditorOptions['keyBindings'];
  } | null>(null);

  const appliedOptions = useRef<AppliedEditorOptions | null>(null);

  useLayoutEffect(() => {
    if (!host.current) return;

    const current = latest.current;

    const editor = new EditorView({
      parent: host.current,
      root: rootOf(host.current),
      state: EditorState.create({
        doc: current.value,
        extensions: extensionsFor(settings, latest, reportedRef),
      }),
    });

    viewRef.current = editor;
    appliedVim.current = { view: editor, vim: current.vim, keyBindings: current.keyBindings };
    appliedOptions.current = {
      view: editor,
      isDisabled: current.isDisabled,
      attributes: current.attributes,
      placeholder: current.placeholder,
    };

    return () => {
      editor.destroy();
      viewRef.current = null;
      appliedVim.current = null;
      appliedOptions.current = null;
    };
  }, [settings, viewRef]);

  useOutsideValue(viewRef, value, reportedRef);

  useLayoutEffect(() => {
    const editor = viewRef.current;

    if (!editor) return;

    const previous = appliedVim.current;

    if (previous?.view === editor && previous.vim === vim && previous.keyBindings === keyBindings) {
      return;
    }

    appliedVim.current = { view: editor, vim, keyBindings };
    editor.dispatch({ effects: settings.vim.reconfigure(editingFor(latest.current)) });
  }, [settings, viewRef, vim, keyBindings]);

  useLayoutEffect(() => {
    const editor = viewRef.current;

    if (!editor) return;

    appliedOptions.current = syncEditorOptions(editor, settings, appliedOptions.current, {
      isDisabled,
      attributes,
      placeholder,
    });
  }, [settings, viewRef, isDisabled, attributes, placeholder]);

  return host;
};
