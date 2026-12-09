import { keyLabelOf } from '@visor/shared/navigation/keybindings';
import { ClipboardPaste, Copy, ExternalLink, Link, Scissors, TextSelect } from 'lucide-react';

import { copyText } from '../controls/useCopy';
import { isMac } from '../keys/keymap';
import type { ContextMenuItem } from './ContextMenu';

type TextField = HTMLInputElement | HTMLTextAreaElement;

const isTextField = (target: Element): target is TextField =>
  (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
  !target.disabled &&
  target.selectionStart !== null;

const copy = (text: string) => void copyText(text);

const cutText = (text: string, restore: () => void) => {
  void copyText(text).then((copied) => {
    if (!copied) return;

    restore();
    // oxlint-disable-next-line typescript/no-deprecated -- only execCommand edits through the field, so React sees it and undo still works
    document.execCommand('delete');
  });
};

const pasteText = (restore: () => void) => {
  void navigator.clipboard
    .readText()
    .then((text) => {
      restore();
      // oxlint-disable-next-line typescript/no-deprecated -- only execCommand edits through the field, so React sees it and undo still works
      document.execCommand('insertText', false, text);
    })
    .catch(() => undefined);
};

type Editable = {
  selected: string;
  readOnly: boolean;
  restore: () => void;
  selectAll: () => void;
};

const fieldEditable = (field: TextField): Editable => {
  const start = field.selectionStart ?? 0;
  const end = field.selectionEnd ?? start;

  return {
    selected: field.value.slice(start, end),
    readOnly: field.readOnly,
    restore: () => {
      field.focus();
      field.setSelectionRange(start, end);
    },
    selectAll: () => {
      field.focus();
      field.select();
    },
  };
};

const contentEditable = (editor: HTMLElement): Editable => {
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined;

  return {
    selected: selection?.toString() ?? '',
    readOnly: false,
    restore: () => {
      editor.focus();

      if (!range) return;

      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    },
    selectAll: () => {
      editor.focus();
      window.getSelection()?.selectAllChildren(editor);
    },
  };
};

const modShortcut = (key: string) => keyLabelOf(`Mod+${key}`, isMac());

type ClipboardActions = {
  selected: boolean;
  copy: () => void;
  cut?: (() => void) | undefined;
  paste?: (() => void) | undefined;
};

export const clipboardItems = ({
  selected,
  copy: copySelected,
  cut,
  paste,
}: ClipboardActions): ContextMenuItem[] =>
  [
    cut && {
      id: 'cut',
      label: 'Cut',
      icon: Scissors,
      shortcut: modShortcut('x'),
      isDisabled: !selected,
      onAction: cut,
    },
    {
      id: 'copy',
      label: 'Copy',
      icon: Copy,
      shortcut: modShortcut('c'),
      isDisabled: !selected,
      onAction: copySelected,
    },
    paste && {
      id: 'paste',
      label: 'Paste',
      icon: ClipboardPaste,
      shortcut: modShortcut('v'),
      onAction: paste,
    },
  ].filter((item) => item !== undefined);

// insertText and delete go through the editor, so React sees the change and undo still works.
const editItems = ({ selected, readOnly, restore, selectAll }: Editable): ContextMenuItem[] => [
  ...clipboardItems({
    selected: Boolean(selected),
    copy: () => copy(selected),
    // Like paste, wait until the menu has closed and released focus back to the field.
    cut: readOnly ? undefined : () => cutText(selected, restore),
    paste: readOnly ? undefined : () => pasteText(restore),
  }),
  {
    id: 'select-all',
    label: 'Select all',
    icon: TextSelect,
    shortcut: modShortcut('a'),
    onAction: selectAll,
  },
];

const linkItems = (link: HTMLAnchorElement): ContextMenuItem[] => [
  {
    id: 'open-link',
    label: 'Open link',
    icon: ExternalLink,
    onAction: () => window.open(link.href, '_blank', 'noopener,noreferrer'),
  },
  { id: 'copy-link', label: 'Copy link address', icon: Link, onAction: () => copy(link.href) },
];

export const fallbackSections = (target: EventTarget | null): ContextMenuItem[][] => {
  if (!(target instanceof Element)) return [];

  if (isTextField(target)) return [editItems(fieldEditable(target))];

  const editor = target.closest('[contenteditable="true"]');

  if (editor instanceof HTMLElement) return [editItems(contentEditable(editor))];

  const sections: ContextMenuItem[][] = [];
  const selected = window.getSelection()?.toString().trim();

  if (selected) {
    sections.push(clipboardItems({ selected: true, copy: () => copy(selected) }));
  }

  const link = target.closest('a[href]');

  if (link instanceof HTMLAnchorElement) sections.push(linkItems(link));

  return sections;
};
