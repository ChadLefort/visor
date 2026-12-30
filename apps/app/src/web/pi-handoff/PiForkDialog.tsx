import { useMutation } from '@tanstack/react-query';
import { errorText } from '@visor/ui/api';
import { IconButton, Modal } from '@visor/ui/controls/controls';
import { copyText } from '@visor/ui/controls/useCopy';
import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FC } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { createPiFork } from './api';
import { PiForkPanel } from './PiForkPanel';
import type { PiForkPanelProps } from './PiForkPanel';
import './assets/pi-handoff.css';

const usePiForkPanel = (ticketKey: string): PiForkPanelProps => {
  const [copyStatus, setCopyStatus] = useState<PiForkPanelProps['copyStatus']>('idle');

  // oxlint-disable-next-line react-doctor/query-mutation-missing-invalidation -- The fork result is read from the mutation itself; no cached query changes.
  const making = useMutation({
    mutationFn: () => createPiFork(ticketKey),
    onMutate: () => setCopyStatus('idle'),
  });

  const copy = async (command: string) =>
    setCopyStatus((await copyText(command)) ? 'copied' : 'manual');

  return {
    ticketKey,
    fork: making.data,
    copyStatus,
    busy: making.isPending,
    error: making.error ? errorText(making.error) : undefined,
    onFork: () => making.mutate(),
    onCopy: (command) => {
      void copy(command);
    },
  };
};

type PiForkDialogProps = {
  ticketKey: string;
  label: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

export const PiForkDialog: FC<PiForkDialogProps> = ({ ticketKey, label, isOpen, onOpenChange }) => {
  const dialog = useRef<HTMLDivElement>(null);
  const panel = usePiForkPanel(ticketKey);

  return (
    <ModalOverlay
      className="pi-fork-overlay dialog-overlay"
      isDismissable
      isOpen={isOpen}
      onOpenChange={onOpenChange}
    >
      <Modal className="pi-fork-modal dialog-modal">
        <Dialog ref={dialog} className="pi-fork-dialog">
          <header className="pi-fork-heading">
            <Heading slot="title">Fork {label} to Pi</Heading>
            <IconButton label="Close Pi fork" slot="close">
              <X size={18} />
            </IconButton>
          </header>
          <PiForkPanel
            {...panel}
            onFork={() => {
              // oxlint-disable-next-line visor/comments -- a browser drops focus out of the dialog when the focused button is disabled
              dialog.current?.querySelector<HTMLButtonElement>('[slot="close"]')?.focus();
              panel.onFork();
            }}
          />
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
