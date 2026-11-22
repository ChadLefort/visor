import { Folder, Link2, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

type SheetState = { isOpen: boolean; onOpenChange: (open: boolean) => void };

/** Something + opens a sheet of its own for, like linking or where a new chat works. */
export type ComposerPicker = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** What it's set to now, shown at the row's end. */
  value?: string;
  sheet: (state: SheetState) => ReactNode;
};

/** The picker for linking a todo, event, ticket or pull request, in `sheet`. */
export const linkPicker = (sheet: ComposerPicker['sheet']): ComposerPicker => ({
  id: 'link',
  label: 'Link a todo, event, ticket or pull request',
  icon: Link2,
  sheet,
});

/** The picker for where a new chat works, now `value`, in `sheet`. */
export const folderPicker = (value: string, sheet: ComposerPicker['sheet']): ComposerPicker => ({
  id: 'folder',
  label: 'Folder',
  icon: Folder,
  value,
  sheet,
});
