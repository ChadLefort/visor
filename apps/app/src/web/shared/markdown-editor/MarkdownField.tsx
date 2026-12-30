import { insertNewline } from '@codemirror/commands';
import { insertNewlineContinueMarkup, markdown, markdownLanguage } from '@codemirror/lang-markdown';
import type { Extension } from '@codemirror/state';
import type { EditorView, KeyBinding } from '@codemirror/view';
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { FC, RefObject } from 'react';

import { useTextEditor } from '~/web/shared/useTextEditor';

import { focusWhenMounted } from './focus-markdown-editor';

type MarkdownFieldProps = {
  value: string;
  onChange: (value: string) => void;
  labelId: string;
  placeholder?: string;
  isDisabled?: boolean;
  maxLength: number;
  focusOnMount: boolean | 'end';
  menu?: { id: string; active?: string };
  viewRef: RefObject<EditorView | null>;
  onKeyDown: (event: KeyboardEvent, view: EditorView) => boolean;
  onFiles: (files: DataTransfer | null, event: ClipboardEvent | DragEvent) => boolean;
  onUpdate: (view: EditorView) => void;
  vim?: Extension;
};

const fieldKeys = (keys: readonly KeyBinding[]): readonly KeyBinding[] => [
  {
    key: 'Enter',
    run: (target) => insertNewlineContinueMarkup(target) || insertNewline(target),
    shift: insertNewline,
  },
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

export const MarkdownField: FC<MarkdownFieldProps> = (props) => {
  const { value, labelId, placeholder, isDisabled, menu, vim, focusOnMount, viewRef } = props;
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
    const view = viewRef.current;

    if (!focusOnMount || !view) return;

    if (focusOnMount === 'end') view.dispatch({ selection: { anchor: view.state.doc.length } });

    return focusWhenMounted(view);
  }, [focusOnMount, viewRef]);

  useEffect(() => {
    const view = viewRef.current;

    if (isDisabled || !blurredOff.current || !view) return;

    blurredOff.current = false;

    const active = view.dom.ownerDocument.activeElement;

    if (!active || active === view.dom.ownerDocument.body) view.focus();
  }, [isDisabled, viewRef]);

  return <div ref={host} className="markdown-editor-field" />;
};
