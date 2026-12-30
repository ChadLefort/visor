import type { ComponentProps, FC } from 'react';
import { Dialog, ModalOverlay } from 'react-aria-components';

import { Modal } from '../controls/controls';

type ModalDialogProps = ComponentProps<typeof Dialog> & {
  overlayClassName: string;
  modalClassName: string;
  isOpen?: boolean;
  isDismissable?: boolean;
  onClose: () => void;
};

export const ModalDialog: FC<ModalDialogProps> = ({
  overlayClassName,
  modalClassName,
  isOpen = true,
  isDismissable = true,
  onClose,
  ...dialog
}) => (
  <ModalOverlay
    className={overlayClassName}
    isOpen={isOpen}
    isDismissable={isDismissable}
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
    <Modal className={modalClassName}>
      <Dialog {...dialog} />
    </Modal>
  </ModalOverlay>
);
