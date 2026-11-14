import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type PiFork,
  type PiForkCommand,
  type PiForkInput,
  type PiForkPreparation,
} from '@visor/shared/pi-handoff';
import { errorText } from '@visor/ui/api';
import { Button, IconButton, TextArea } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { copyText } from '@visor/ui/useCopy';
import { Copy, GitFork, X } from 'lucide-react';
import { type FC, useRef, useState } from 'react';
import {
  Dialog,
  Heading,
  Label,
  Link,
  Modal,
  ModalOverlay,
  TextField,
} from 'react-aria-components';

import { createPiFork, piForkDownloadPath, readPiForkCommand, readPiForkPreparation } from './api';
import {
  canRefreshPiForkAttempt,
  nextFork,
  type PiForkAttempt,
  refreshPiForkAttempt,
} from './attempt';
import './assets/pi-handoff.css';

type PiForkPanelProps = {
  preparation?: PiForkPreparation;
  fork?: PiFork;
  command?: PiForkCommand;
  copyStatus: 'idle' | 'copied' | 'manual';
  busy: boolean;
  forkAttempted: boolean;
  /** The request may have reached the server; sending it again returns that session. */
  retryable?: boolean;
  /** The conversation went on after this session was made. */
  outdated?: boolean;
  canRefresh: boolean;
  error?: string;
  onRefresh: () => void;
  onFork: () => void;
  onCopy: () => void;
};

const PiForkIntro: FC = () => (
  <>
    <p>
      Copy the current conversation into the Pi CLI. The app keeps running, and changes do not sync
      back.
    </p>
    <details className="pi-fork-details">
      <summary className="disclosure-summary">What’s copied</summary>
      <p>
        The current conversation context, including any summaries. Reviewer conversations, task
        approvals and private app state stay in the app.
      </p>
    </details>
  </>
);

type PiForkDownloadProps = { fork: PiFork };

const PiForkDownload: FC<PiForkDownloadProps> = ({ fork }) => (
  <>
    <p role="status">Session ready · {fork.messageCount} messages.</p>
    <Link
      className="button button-quiet"
      href={piForkDownloadPath(fork.ticketKey, fork.id)}
      download
    >
      Download session
    </Link>
    <p className="pi-fork-help">
      The download stays unchanged when you continue in Pi. Review it for sensitive content before
      sharing.
    </p>
  </>
);

type PiForkCommandSectionProps = Pick<PiForkPanelProps, 'copyStatus' | 'onCopy'> & {
  command: PiForkCommand;
};

const PiForkCommandSection: FC<PiForkCommandSectionProps> = ({ command, copyStatus, onCopy }) => (
  <section className="pi-fork-command" aria-label="Resume in Pi">
    <p>Run this on the computer hosting the app, with the Pi CLI installed.</p>
    <TextField isReadOnly value={command.command} className="pi-fork-command-field">
      <Label>Resume command</Label>
      <TextArea rows={4} />
    </TextField>
    <Button className="button" onPress={onCopy}>
      <Copy size={17} />
      Copy command
    </Button>
    {copyStatus === 'copied' && <p role="status">Copied. Run it in your terminal.</p>}
    {copyStatus === 'manual' && (
      <p role="status">Clipboard unavailable. Select and copy the command above.</p>
    )}
    <p className="pi-fork-help">
      Pi opens a separate folder, not the task’s checkout. This is not a sandbox.
    </p>
    <p className="pi-fork-warning">
      Before using the task’s checkout, stop the task in the app and verify its work and cleanup
      have finished. Don’t let both sessions write there.
    </p>
  </section>
);

type PiForkCreateProps = Pick<
  PiForkPanelProps,
  'preparation' | 'busy' | 'forkAttempted' | 'retryable' | 'error' | 'onFork'
>;

// The session is read first, so the button says so until it's ready.
const createLabel = (preparing: boolean, retryable?: boolean) => {
  if (preparing) return 'Preparing…';

  return retryable ? 'Try again' : 'Create Pi session';
};

const PiForkCreate: FC<PiForkCreateProps> = ({
  preparation,
  busy,
  forkAttempted,
  retryable,
  error,
  onFork,
}) => (
  <Button
    className="button"
    onPress={onFork}
    isDisabled={busy || !preparation || (forkAttempted && !retryable)}
  >
    <GitFork size={17} />
    {createLabel(busy || (!preparation && !error), retryable)}
  </Button>
);

export const PiForkPanel: FC<PiForkPanelProps> = ({
  preparation,
  fork,
  command,
  copyStatus,
  busy,
  forkAttempted,
  retryable,
  outdated,
  canRefresh,
  error,
  onRefresh,
  onFork,
  onCopy,
}) => (
  <div className="pi-fork-content">
    <PiForkIntro />
    {!fork && (
      <PiForkCreate
        preparation={preparation}
        busy={busy}
        forkAttempted={forkAttempted}
        retryable={retryable}
        error={error}
        onFork={onFork}
      />
    )}
    {fork && outdated && (
      <div>
        <p>The conversation went on after this session was made.</p>
        <Button className="button" onPress={onFork} isDisabled={busy}>
          <GitFork size={17} />
          Fork the latest conversation
        </Button>
      </div>
    )}
    {canRefresh && (
      <div>
        <p>The conversation changed. Refresh to copy its latest state.</p>
        <Button className="button" onPress={onRefresh} isDisabled={busy}>
          Refresh conversation
        </Button>
      </div>
    )}
    {fork && <PiForkDownload fork={fork} />}
    {command && <PiForkCommandSection command={command} copyStatus={copyStatus} onCopy={onCopy} />}
    {error && <ErrorNotice>{error}</ErrorNotice>}
  </div>
);

const usePiForkPreparation = (ticketKey: string, isOpen: boolean) =>
  useQuery({
    queryKey: ['pi-fork-preparation', ticketKey],
    queryFn: () => readPiForkPreparation(ticketKey),
    enabled: isOpen,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

const usePiForkCommand = (ticketKey: string, isOpen: boolean, exported?: PiFork) =>
  useQuery({
    queryKey: ['pi-fork-command', ticketKey, exported?.id],
    queryFn: () => {
      if (!exported) throw new Error('Export the session first.');

      return readPiForkCommand(ticketKey, exported.id);
    },
    enabled: isOpen && Boolean(exported),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

const usePiForkRefresh = (
  ticketKey: string,
  attempt: PiForkAttempt,
  onRefreshed: (requestId: string) => void,
) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: () =>
      refreshPiForkAttempt(
        attempt,
        () => readPiForkPreparation(ticketKey),
        () => crypto.randomUUID(),
      ),
    onSuccess: ({ preparation: next, request }) => {
      client.setQueryData(['pi-fork-preparation', ticketKey], next);
      onRefreshed(request.requestId);
    },
    retry: false,
  });
};

// Copies the command, falling back to selecting it by hand where the clipboard is refused.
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
    retry: false,
  });

  const exported = fork.data && !('kind' in fork.data) ? fork.data : undefined;
  const command = usePiForkCommand(ticketKey, isOpen, exported);
  const attempt = { request: fork.variables, result: fork.data };

  const refresh = usePiForkRefresh(ticketKey, attempt, (next) => {
    setRequestId(next);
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
    onCopy: () => copy(command.data?.command),
  };
};

type PiForkButtonProps = {
  ticketKey: string;
  /** What the dialog calls the conversation; a chat's ID means nothing to the owner. */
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
        className="pi-fork-overlay"
        isDismissable
        isOpen={isOpen}
        onOpenChange={setIsOpen}
      >
        <Modal className="pi-fork-modal">
          <Dialog ref={dialog} className="pi-fork-dialog">
            <header className="pi-fork-heading">
              <Heading slot="title">Fork {label} to Pi</Heading>
              <IconButton label="Close Pi fork" slot="close">
                <X size={22} />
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
