import type { FC, ReactNode } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';

import { errorText } from './api';
import { Button } from './controls';
import { ErrorNotice } from './ErrorNotice';
import './assets/confirm-dialog.css';

type ConfirmDialogProps = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  pending: boolean;
  error?: unknown;
  confirmDisabled?: boolean;
  /** Primary for what can be done again; Stop, the default, for what can't be taken back. */
  tone?: 'primary' | 'stop';
  onConfirm: () => void;
};

export const ConfirmDialog: FC<ConfirmDialogProps> = ({
  isOpen,
  onOpenChange,
  title,
  children,
  confirmLabel,
  pendingLabel,
  pending,
  error,
  confirmDisabled = false,
  tone = 'stop',
  onConfirm,
}) => (
  <ModalOverlay
    className="confirm-overlay dialog-overlay"
    isOpen={isOpen}
    isDismissable={!pending}
    onOpenChange={(next) => {
      if (!pending) onOpenChange(next);
    }}
  >
    <Modal className="confirm-modal dialog-modal" isKeyboardDismissDisabled={pending}>
      <Dialog role="alertdialog">
        <Heading slot="title">{title}</Heading>
        {children}
        {Boolean(error) && <ErrorNotice>{errorText(error)}</ErrorNotice>}
        <div className="confirm-actions">
          <Button
            className="button button-quiet"
            autoFocus
            onPress={() => onOpenChange(false)}
            isDisabled={pending}
          >
            Cancel
          </Button>
          <Button
            className={tone === 'stop' ? 'button button-danger' : 'button button-primary'}
            onPress={onConfirm}
            isDisabled={confirmDisabled || pending}
          >
            {pending ? pendingLabel : confirmLabel}
          </Button>
        </div>
      </Dialog>
    </Modal>
  </ModalOverlay>
);
