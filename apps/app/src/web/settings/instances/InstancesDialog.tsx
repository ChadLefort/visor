import { Modal } from '@visor/ui/controls/controls';
import type { FC, ReactNode } from 'react';
import { Dialog, ModalOverlay } from 'react-aria-components';

type InstancesDialogProps = {
  isOpen?: boolean;
  onClose: () => void;
  className: string;
  'aria-label'?: string;
  children: ReactNode;
};

export const InstancesDialog: FC<InstancesDialogProps> = ({
  isOpen = true,
  onClose,
  className,
  children,
  ...label
}) => (
  <ModalOverlay
    className="confirm-overlay dialog-overlay"
    isOpen={isOpen}
    isDismissable
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
    <Modal className="confirm-modal dialog-modal">
      <Dialog className={className} {...label}>
        {children}
      </Dialog>
    </Modal>
  </ModalOverlay>
);
