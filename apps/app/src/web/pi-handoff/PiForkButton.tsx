import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PiFork, PiForkInput } from '@visor/shared/chats/pi-handoff';
import { errorText } from '@visor/ui/api';
import { IconButton, Modal } from '@visor/ui/controls/controls';
import { copyText } from '@visor/ui/controls/useCopy';
import { GitFork, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FC } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import { createPiFork, readPiForkCommand, readPiForkPreparation } from './api';
import { canRefreshPiForkAttempt, nextFork } from './attempt';
import { PiForkPanel } from './PiForkPanel';
import type { PiForkPanelProps } from './PiForkPanel';
import './assets/pi-handoff.css';

const piForkPreparationKey = (ticketKey: string) => ['pi-fork-preparation', ticketKey] as const;

const usePiForkPreparation = (ticketKey: string, isOpen: boolean) =>
  useQuery({
    queryKey: piForkPreparationKey(ticketKey),
    queryFn: () => readPiForkPreparation(ticketKey),
    enabled: isOpen,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

const piForkCommandKey = (ticketKey: string, exportId?: string) =>
  ['pi-fork-command', ticketKey, exportId] as const;

const usePiForkCommand = (ticketKey: string, isOpen: boolean, exported?: PiFork) =>
  useQuery({
    queryKey: piForkCommandKey(ticketKey, exported?.id),
    queryFn: () => {
      if (!exported) throw new Error('Export the session first.');

      return readPiForkCommand(ticketKey, exported.id);
    },
    enabled: isOpen && Boolean(exported),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

const usePiForkRefresh = (ticketKey: string, onRefreshed: () => void) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () => readPiForkPreparation(ticketKey),
    onSuccess: (next) => {
      client.setQueryData(piForkPreparationKey(ticketKey), next);
      onRefreshed();
    },
  });
};

const useCopyStatus = () => {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'manual'>('idle');

  const copy = async (command?: string) => {
    if (!command) return;

    setCopyStatus((await copyText(command)) ? 'copied' : 'manual');
  };

  return { copyStatus, setCopyStatus, copy };
};

const usePiForkPanel = (ticketKey: string, isOpen: boolean): PiForkPanelProps => {
  const [requestId, setRequestId] = useState<string>(() => crypto.randomUUID());
  const { copyStatus, setCopyStatus, copy } = useCopyStatus();
  const preparation = usePiForkPreparation(ticketKey, isOpen);

  // oxlint-disable-next-line react-doctor/query-mutation-missing-invalidation -- The fork result is read from the mutation itself; no cached query changes.
  const fork = useMutation({
    mutationFn: (request: PiForkInput) => createPiFork(ticketKey, request),
  });

  const exported = fork.data && !('kind' in fork.data) ? fork.data : undefined;
  const command = usePiForkCommand(ticketKey, isOpen, exported);
  const attempt = { request: fork.variables, result: fork.data };

  const refresh = usePiForkRefresh(ticketKey, () => {
    setRequestId(crypto.randomUUID());
    setCopyStatus('idle');
    fork.reset();
  });

  const error = preparation.error ?? fork.error ?? command.error ?? refresh.error;
  const latest = preparation.data?.checkpointId;
  const outdated = Boolean(exported && latest && exported.checkpointId !== latest);

  return {
    preparation: preparation.data,
    fork: exported,
    command: command.data,
    copyStatus,
    busy: fork.isPending || refresh.isPending,
    forkAttempted: fork.status !== 'idle',
    retryable: fork.isError,
    outdated,
    canRefresh: canRefreshPiForkAttempt(attempt),
    error: error ? errorText(error) : undefined,
    onFork: () => {
      const next = nextFork({
        failed: fork.isError ? fork.variables : undefined,
        idle: fork.status === 'idle',
        outdated,
        requestId,
        latest,
      });

      if (!next) return;

      if (next.requestId !== requestId) {
        setRequestId(next.requestId);
        setCopyStatus('idle');
      }

      fork.mutate(next);
    },
    onRefresh: () => {
      if (canRefreshPiForkAttempt(attempt)) refresh.mutate();
    },
    onCopy: () => {
      void copy(command.data?.command);
    },
  };
};

type PiForkButtonProps = {
  ticketKey: string;
  label?: string;
  hideTrigger?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
};

const PiForkController: FC<PiForkButtonProps> = ({
  ticketKey,
  label = ticketKey,
  hideTrigger,
  isOpen: controlledOpen,
  onOpenChange,
}) => {
  const [localOpen, setLocalOpen] = useState(false);
  const isOpen = controlledOpen ?? localOpen;

  const setIsOpen = (open: boolean) => {
    setLocalOpen(open);
    onOpenChange?.(open);
  };

  const dialog = useRef<HTMLDivElement>(null);
  const panel = usePiForkPanel(ticketKey, isOpen);

  return (
    <>
      {!hideTrigger && (
        <IconButton label="Fork to Pi" onPress={() => setIsOpen(true)}>
          <GitFork size={18} />
        </IconButton>
      )}
      <ModalOverlay
        className="pi-fork-overlay dialog-overlay"
        isDismissable
        isOpen={isOpen}
        onOpenChange={setIsOpen}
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
                // Keep focus in the dialog before the create action disables or disappears.
                dialog.current?.querySelector<HTMLButtonElement>('[slot="close"]')?.focus();
                panel.onFork();
              }}
            />
          </Dialog>
        </Modal>
      </ModalOverlay>
    </>
  );
};

export const PiForkButton: FC<PiForkButtonProps> = (props) => (
  <PiForkController key={props.ticketKey} {...props} />
);
