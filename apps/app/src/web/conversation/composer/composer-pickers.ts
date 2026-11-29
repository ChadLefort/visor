import { Folder, Link2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

type SheetState = { isOpen: boolean; onOpenChange: (open: boolean) => void };

export type ComposerPicker = {
  id: string;
  label: string;
  icon: LucideIcon;
  value?: string;
  sheet: (state: SheetState) => ReactNode;
};

export const linkPicker = (sheet: ComposerPicker['sheet']): ComposerPicker => ({
  id: 'link',
  label: 'Link a todo, event, ticket or pull request',
  icon: Link2,
  sheet,
});

export const folderPicker = (value: string, sheet: ComposerPicker['sheet']): ComposerPicker => ({
  id: 'folder',
  label: 'Folder',
  icon: Folder,
  value,
  sheet,
});
