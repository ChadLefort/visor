import { ClipboardPaste, Copy, ExternalLink, Link, Scissors, TextSelect } from 'lucide-react';

import { copyText } from '../controls/useCopy';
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

// insertText and delete go through the editor, so React sees the change and undo still works.
const editItems = ({ selected, readOnly, restore, selectAll }: Editable): ContextMenuItem[] => [
  {
    id: 'cut',
    label: 'Cut',
    icon: Scissors,
    shortcut: '⌘X',
    isDisabled: !selected || readOnly,
    // Like paste, wait until the menu has closed and released focus back to the field.
    onAction: () => cutText(selected, restore),
  },
  {
    id: 'copy',
    label: 'Copy',
    icon: Copy,
    shortcut: '⌘C',
    isDisabled: !selected,
    onAction: () => copy(selected),
  },
  {
    id: 'paste',
    label: 'Paste',
    icon: ClipboardPaste,
    shortcut: '⌘V',
    isDisabled: readOnly,
    onAction: () => pasteText(restore),
  },
  { id: 'select-all', label: 'Select all', icon: TextSelect, shortcut: '⌘A', onAction: selectAll },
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
    sections.push([
      { id: 'copy', label: 'Copy', icon: Copy, shortcut: '⌘C', onAction: () => copy(selected) },
    ]);
  }

  const link = target.closest('a[href]');

  if (link instanceof HTMLAnchorElement) sections.push(linkItems(link));

  return sections;
};
