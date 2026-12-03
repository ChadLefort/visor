import type { FileDiffMetadata } from '@pierre/diffs';
import { Modal } from '@visor/ui/controls/controls';
import { useMemo } from 'react';
import type { FC } from 'react';
import { Dialog, ModalOverlay } from 'react-aria-components';

import { swipeToClose } from '~/web/dashboard/sheet/sheet-close';
import '~/web/dashboard/assets/mobile.css';

import { ChangedFileTree } from './ChangedFileTree';

type FileTreeDrawerProps = {
  files: FileDiffMetadata[];
  selected: string;
  commentCounts: Map<string, number>;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (name: string) => void;
};

export const FileTreeDrawer: FC<FileTreeDrawerProps> = ({
  files,
  selected,
  commentCounts,
  isOpen,
  onOpenChange,
  onSelect,
}) => {
  const swipeRef = useMemo(() => swipeToClose('left', () => onOpenChange(false)), [onOpenChange]);

  return (
    <ModalOverlay
      className="side-sheet-overlay side-sheet-overlay-left diff-tree-drawer"
      isDismissable
      isOpen={isOpen}
      onOpenChange={onOpenChange}
    >
      <Modal ref={swipeRef} className="side-sheet side-sheet-left" data-side-sheet>
        <Dialog className="side-sheet-dialog" aria-label="Changed files">
          <div className="side-sheet-body">
            <ChangedFileTree
              key={files.map((file) => file.name).join('\n')}
              files={files}
              selected={selected}
              commentCounts={commentCounts}
              onSelect={(name) => {
                onSelect(name);
                onOpenChange(false);
              }}
            />
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
