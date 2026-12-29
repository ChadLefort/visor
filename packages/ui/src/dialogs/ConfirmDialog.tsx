import type { FC, ReactNode } from 'react';
import { Button, Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { errorText } from '../api';
import { Modal } from '../controls/controls';
import { ErrorNotice } from '../feedback/ErrorNotice';
import './assets/confirm-dialog.css';

export type ConfirmAction = { isPending: boolean } & (
  { error: unknown; reset: () => void } | { error?: undefined; reset?: undefined }
);

type ConfirmDialogProps = {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  action?: ConfirmAction;
  confirmDisabled?: boolean;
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
  action,
  confirmDisabled = false,
  tone = 'stop',
  onConfirm,
}) => {
  const pending = action?.isPending ?? false;

  const change = (open: boolean) => {
    if (pending) return;

    if (!open) action?.reset?.();

    onOpenChange(open);
  };

  return (
    <ModalOverlay
      className="confirm-overlay dialog-overlay"
      isOpen={isOpen}
      isDismissable={!pending}
      onOpenChange={change}
    >
      <Modal className="confirm-modal dialog-modal" isKeyboardDismissDisabled={pending}>
        <Dialog role="alertdialog">
          <Heading slot="title">{title}</Heading>
          {children}
          {Boolean(action?.error) && <ErrorNotice>{errorText(action?.error)}</ErrorNotice>}
          <div className="confirm-actions">
            <Button
              className="button button-quiet"
              autoFocus
              onPress={() => change(false)}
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
};
