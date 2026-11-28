import { insertNewline } from '@codemirror/commands';
import { deleteMarkupBackward, insertNewlineContinueMarkup } from '@codemirror/lang-markdown';
// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- The composer is on screen at once, so CodeMirror loads eagerly.
import { Compartment, EditorSelection, type Extension, type StateCommand } from '@codemirror/state';
import type { EditorView, KeyBinding } from '@codemirror/view';
import { fileSyntax } from '@visor/editor/file-editor/file-syntax';
import type { MentionSources } from '@visor/shared/mentions';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import {
  type FC,
  type Ref,
  type RefObject,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { showPinnedBar } from '~/web/shared/layout/pinned-bar';
import { useTextEditor } from '~/web/shared/useTextEditor';

import { mentionChips } from '../mentions/mention-chips';
import { composerMarkdown } from './markdown';

/** The parts of a textarea the composer's menus and quotes use. */
export type ComposerField = {
  readonly value: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  setSelectionRange: (start: number, end: number) => void;
  focus: () => void;
};

// Reads the editor when asked, so the handle works whenever the editor is there.
const fieldFor = (view: () => EditorView | null): ComposerField => ({
  get value() {
    return view()?.state.doc.toString() ?? '';
  },
  get selectionStart() {
    return view()?.state.selection.main.from ?? 0;
  },
  get selectionEnd() {
    return view()?.state.selection.main.to ?? 0;
  },
  setSelectionRange: (start, end) => {
    const editor = view();
    const length = editor?.state.doc.length ?? 0;

    editor?.dispatch({
      selection: EditorSelection.range(Math.min(start, length), Math.min(end, length)),
      scrollIntoView: true,
    });
  },
  focus: () => {
    const editor = view();

    if (!editor) return;

    showPinnedBar(editor.dom);
    editor.focus();
  },
});

// Shift+Enter on an empty quote line leaves the quote, the way it leaves an empty list item.
const leaveEmptyQuote: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);

  if (!main.empty || !/^\s*>\s*$/.test(line.text)) return false;

  dispatch(state.update({ changes: { from: line.from, to: line.to }, userEvent: 'delete' }));

  return true;
};

type ComposerEditorProps = {
  bash?: boolean;
  value: string;
  onChange: (value: string) => void;
  onTextInput?: (text: string, empty: boolean) => boolean;
  onSelectionChange?: (start: number, end: number) => void;
  label: string;
  placeholder?: string;
  isDisabled: boolean;
  maxLength: number;
  /** The slash menu's list while it's open, and its highlighted option. */
  menu?: { id: string; active?: string };
  ref: Ref<ComposerField>;
  /** Keys come here before the editor's own; returning true keeps them from it. */
  onKeyDown: (event: KeyboardEvent) => boolean;
  onPaste: (event: ClipboardEvent) => void;
  /** Vim, with its own undo, once it's on and loaded. */
  vim?: Extension;
  mentions?: MentionSources;
};

type EditorSettings = Record<'mentions' | 'language', Compartment>;

// Keep spelling hints without replacing developer terms as the message is typed.
const attributesFor = (label: string, menu: ComposerEditorProps['menu']) => ({
  'aria-label': label,
  spellcheck: 'true',
  autocorrect: 'off',
  autocapitalize: 'sentences',
  ...(menu
    ? {
        role: 'combobox',
        'aria-expanded': 'true',
        'aria-haspopup': 'listbox',
        'aria-autocomplete': 'list',
        'aria-controls': menu.id,
        ...(menu.active ? { 'aria-activedescendant': menu.active } : {}),
      }
    : {}),
});

const composerKeys = (keys: readonly KeyBinding[]): readonly KeyBinding[] => [
  {
    key: 'Shift-Enter',
    // Code gets a plain new line; a chat box shouldn't indent for you.
    run: (target) =>
      leaveEmptyQuote(target) || insertNewlineContinueMarkup(target) || insertNewline(target),
  },
  { key: 'Backspace', run: deleteMarkupBackward },
  ...keys,
];

// Sources change only when their lists do; the files' paths arrive as a fresh list each render.
const useMentionChips = (
  view: RefObject<EditorView | null>,
  settings: EditorSettings,
  mentions: MentionSources | undefined,
) => {
  const instances = mentions?.instances;
  const conversations = mentions?.conversations;
  const models = mentions?.models;
  const agents = mentions?.agents;
  const definitions = mentions?.definitions;
  const files = mentions?.files?.join('\n') ?? '';

  useLayoutEffect(() => {
    view.current?.dispatch({
      effects: settings.mentions.reconfigure(
        instances && models
          ? mentionChips({
              instances,
              conversations,
              models,
              agents,
              definitions,
              files: files ? files.split('\n') : [],
            })
          : [],
      ),
    });
  }, [view, settings, instances, conversations, models, agents, definitions, files]);
};

const useComposerLanguage = (
  view: RefObject<EditorView | null>,
  settings: EditorSettings,
  bash: boolean | undefined,
) => {
  const { theme } = useSyntaxTheme();
  const languageKey = bash ? theme : null;
  const appliedLanguage = useRef<{ view: EditorView; key: typeof languageKey } | null>(null);

  useLayoutEffect(() => {
    const editor = view.current;

    if (!editor) return;

    const current = appliedLanguage.current?.view === editor ? appliedLanguage.current.key : null;

    if (current === languageKey) return;

    appliedLanguage.current = { view: editor, key: languageKey };
    editor.dispatch({
      effects: settings.language.reconfigure(
        languageKey ? fileSyntax({ language: 'bash', theme: languageKey }) : composerMarkdown(),
      ),
    });
  }, [view, settings, languageKey]);
};

/**
 * The message box: plain Markdown underneath, drawn the way it'll read once sent. Enter belongs to
 * the composer; Shift+Enter starts a new line and carries on a list or quote.
 */
export const ComposerEditor: FC<ComposerEditorProps> = (props) => {
  const { value, label, placeholder, isDisabled, menu, vim, mentions, ref, bash } = props;
  const view = useRef<EditorView>(null);

  const [settings] = useState<EditorSettings>(() => ({
    mentions: new Compartment(),
    language: new Compartment(),
  }));

  const host = useTextEditor({
    value,
    viewRef: view,
    isDisabled,
    placeholder,
    vim,
    maxLength: props.maxLength,
    attributes: attributesFor(label, menu),
    keyBindings: composerKeys,
    extensions: [settings.language.of(composerMarkdown()), settings.mentions.of([])],
    onChange: props.onChange,
    onKeyDown: props.onKeyDown,
    onPaste: (event) => {
      props.onPaste(event);

      return event.defaultPrevented;
    },
    // Files dropped here go to the composer's attachments instead of the text.
    onDrop: (event) => Boolean(event.dataTransfer?.files.length),
    onTextInput: props.onTextInput,
    onUpdate: (editor) => {
      const { from, to } = editor.state.selection.main;

      props.onSelectionChange?.(from, to);
    },
  });

  useImperativeHandle(ref, () => fieldFor(() => view.current), []);
  useComposerLanguage(view, settings, bash);
  useMentionChips(view, settings, mentions);

  return <div ref={host} className="composer-editor" data-bash={bash || undefined} />;
};
