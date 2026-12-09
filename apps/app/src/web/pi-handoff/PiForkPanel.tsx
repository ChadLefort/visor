import type { PiFork, PiForkCommand, PiForkPreparation } from '@visor/shared/chats/pi-handoff';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Copy, GitFork } from 'lucide-react';
import type { FC } from 'react';
import { Button, Label, Link, TextArea, TextField } from 'react-aria-components';

import { piForkDownloadPath } from './api';

export type PiForkPanelProps = {
  preparation?: PiForkPreparation;
  fork?: PiFork;
  command?: PiForkCommand;
  copyStatus: 'idle' | 'copied' | 'manual';
  busy: boolean;
  forkAttempted: boolean;
  retryable?: boolean;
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
      Pi opens a separate directory, not the task’s checkout. This is not a sandbox.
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
