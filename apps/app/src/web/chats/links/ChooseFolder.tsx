import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import type { FC, RefObject } from 'react';

import { FolderPathField } from './FolderPathField';

type ChooseFolderProps = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  /** Checks the typed or picked path; the popover closes once it's a folder a chat can use. */
  onChoose: (path: string) => Promise<boolean>;
  error?: string;
};

export const ChooseFolder: FC<ChooseFolderProps> = ({
  isOpen,
  onOpenChange,
  triggerRef,
  onChoose,
  error,
}) => (
  <ResponsivePopover
    title="Choose a folder"
    className="run-actions-popover where-popover"
    placement="top start"
    dialogClassName="picker-dialog"
    isOpen={isOpen}
    onOpenChange={onOpenChange}
    triggerRef={triggerRef}
  >
    <FolderPathField
      error={error}
      onChoose={(path) => {
        void onChoose(path).then((chosen) => {
          if (chosen) onOpenChange(false);
        });
      }}
    />
  </ResponsivePopover>
);
