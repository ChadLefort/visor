import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import type { FC, RefObject } from 'react';

import { DirectoryPathField } from './DirectoryPathField';

type ChooseDirectoryProps = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onChoose: (path: string) => Promise<boolean>;
  error?: string;
};

export const ChooseDirectory: FC<ChooseDirectoryProps> = ({
  isOpen,
  onOpenChange,
  triggerRef,
  onChoose,
  error,
}) => (
  <ResponsivePopover
    title="Choose a directory"
    className="run-actions-popover where-popover"
    placement="top start"
    dialogClassName="picker-dialog"
    isOpen={isOpen}
    onOpenChange={onOpenChange}
    triggerRef={triggerRef}
  >
    <DirectoryPathField
      error={error}
      onChoose={(path) => {
        void onChoose(path).then((chosen) => {
          if (chosen) onOpenChange(false);
        });
      }}
    />
  </ResponsivePopover>
);
