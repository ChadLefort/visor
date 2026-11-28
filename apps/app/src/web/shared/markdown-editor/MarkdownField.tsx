import { insertNewline } from '@codemirror/commands';
import { insertNewlineContinueMarkup, markdown, markdownLanguage } from '@codemirror/lang-markdown';
import type { Extension } from '@codemirror/state';
import type { EditorView, KeyBinding } from '@codemirror/view';
import { type FC, type RefObject, useEffect, useLayoutEffect, useRef } from 'react';

import { useTextEditor } from '~/web/shared/useTextEditor';

import { focusWhenMounted } from './focus-markdown-editor';

type MarkdownFieldProps = {
  value: string;
  onChange: (value: string) => void;
  labelId: string;
  placeholder?: string;
  isDisabled?: boolean;
  maxLength: number;
  focusOnMount: boolean;
  /** The people list while it's open, and its highlighted option. */
  menu?: { id: string; active?: string };
  viewRef: RefObject<EditorView | null>;
  /** Keys come here before the editor's own; returning true keeps them from it. */
  onKeyDown: (event: KeyboardEvent, view: EditorView) => boolean;
  /** Pasted or dropped files; returning true keeps them out of the text. */
  onFiles: (files: DataTransfer | null, event: ClipboardEvent | DragEvent) => boolean;
  /** After the text or the cursor moves, or focus leaves. */
  onUpdate: (view: EditorView) => void;
  /** Vim, with its own undo, once it's on and loaded. */
  vim?: Extension;
};

// Enter carries a list or quote on, and ends it on an empty item, as the textarea did.
const fieldKeys = (keys: readonly KeyBinding[]): readonly KeyBinding[] => [
  {
    key: 'Enter',
    run: (target) => insertNewlineContinueMarkup(target) || insertNewline(target),
    shift: insertNewline,
  },
  // Mod-Enter saves the form the box is in rather than adding a line.
  ...keys.filter(({ key }) => key !== 'Mod-Enter'),
];

const attributesFor = (labelId: string, menu: MarkdownFieldProps['menu']) => ({
  'aria-labelledby': labelId,
  'aria-multiline': 'true',
  role: 'textbox',
  spellcheck: 'true',
  ...(menu
    ? {
        'aria-controls': menu.id,
        ...(menu.active ? { 'aria-activedescendant': menu.active } : {}),
      }
    : {}),
});

/** The Markdown box's text: plain Markdown in CodeMirror, so it has the composer's Vim. */
export const MarkdownField: FC<MarkdownFieldProps> = (props) => {
  const { value, labelId, placeholder, isDisabled, menu, vim, focusOnMount, viewRef } = props;
  // Turned off while its host saves, the text loses focus, and takes it back once it's on again.
  const blurredOff = useRef(false);

  const host = useTextEditor({
    value,
    viewRef,
    isDisabled,
    placeholder,
    vim,
    maxLength: props.maxLength,
    attributes: attributesFor(labelId, menu),
    keyBindings: fieldKeys,
    extensions: markdown({ base: markdownLanguage, addKeymap: false }),
    onChange: props.onChange,
    onKeyDown: props.onKeyDown,
    onPaste: (event) => props.onFiles(event.clipboardData, event),
    onDrop: (event) => props.onFiles(event.dataTransfer, event),
    onBlur: (view) => {
      blurredOff.current = view.contentDOM.contentEditable === 'false';
      props.onUpdate(view);
    },
    onUpdate: props.onUpdate,
  });

  // Once in the page, as a mounting parent like a file's comment slot attaches it after React.
  useLayoutEffect(() => {
    if (focusOnMount && viewRef.current) return focusWhenMounted(viewRef.current);
  }, [focusOnMount, viewRef]);

  // Unless focus has gone somewhere else meanwhile.
  useEffect(() => {
    const view = viewRef.current;

    if (isDisabled || !blurredOff.current || !view) return;

    blurredOff.current = false;

    const active = view.dom.ownerDocument.activeElement;

    if (!active || active === view.dom.ownerDocument.body) view.focus();
  }, [isDisabled, viewRef]);

  return <div ref={host} className="markdown-editor-field" />;
};
