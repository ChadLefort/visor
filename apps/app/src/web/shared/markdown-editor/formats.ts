import type { KeyAction } from '@visor/shared/keybindings';
import {
  Bold,
  Code,
  Heading2,
  Italic,
  Link,
  List,
  ListChecks,
  ListOrdered,
  type LucideIcon,
  Quote,
  SquareCode,
  Strikethrough,
} from 'lucide-react';

import { type Edit, prefixLines, wrapSelection } from './markdown-editing';

export type Format = {
  label: string;
  keys?: KeyAction;
  icon: LucideIcon;
  apply: (edit: Edit) => Edit;
};

/** The editor's formatting buttons, in order; its stand-in draws one blank square for each. */
export const FORMATS: Format[] = [
  { label: 'Heading', icon: Heading2, apply: (edit) => prefixLines(edit, '## ') },
  { label: 'Bold', keys: 'edit.bold', icon: Bold, apply: (edit) => wrapSelection(edit, '**') },
  { label: 'Italic', keys: 'edit.italic', icon: Italic, apply: (edit) => wrapSelection(edit, '_') },
  { label: 'Strikethrough', icon: Strikethrough, apply: (edit) => wrapSelection(edit, '~~') },
  {
    label: 'Inline code',
    keys: 'edit.code',
    icon: Code,
    apply: (edit) => wrapSelection(edit, '`', '`', 'code'),
  },
  {
    label: 'Link',
    keys: 'edit.link',
    icon: Link,
    apply: (edit) => wrapSelection(edit, '[', '](https://)', 'link text'),
  },
  { label: 'Bulleted list', icon: List, apply: (edit) => prefixLines(edit, '- ') },
  {
    label: 'Numbered list',
    icon: ListOrdered,
    apply: (edit) => prefixLines(edit, (index) => `${index + 1}. `),
  },
  { label: 'Checklist', icon: ListChecks, apply: (edit) => prefixLines(edit, '- [ ] ') },
  { label: 'Quote', icon: Quote, apply: (edit) => prefixLines(edit, '> ') },
  {
    label: 'Code block',
    icon: SquareCode,
    apply: (edit) => wrapSelection(edit, '```\n', '\n```', 'code'),
  },
];
