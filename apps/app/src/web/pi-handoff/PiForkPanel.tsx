import { PI_FORK_WORDS } from '@visor/shared/chats/pi-handoff';
import type { PiFork } from '@visor/shared/chats/pi-handoff';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Copy, GitFork } from 'lucide-react';
import type { FC } from 'react';
import { Button, Label, Link, TextArea, TextField } from 'react-aria-components';

import { piForkDownloadPath } from './api';

export type PiForkPanelProps = {
  ticketKey: string;
  fork?: PiFork;
  copyStatus: 'idle' | 'copied' | 'manual';
  busy: boolean;
  error?: string;
  onFork: () => void;
  onCopy: (command: string) => void;
};

const PiForkIntro: FC = () => (
  <>
    <p>{PI_FORK_WORDS.intro}</p>
    <details className="pi-fork-details">
      <summary className="disclosure-summary">What’s copied</summary>
      <p>
        The current conversation context, including any summaries. Reviewer conversations, task
        approvals and private app state stay in the app.
      </p>
    </details>
  </>
);

type PiForkDownloadProps = { ticketKey: string; fork: PiFork };

const PiForkDownload: FC<PiForkDownloadProps> = ({ ticketKey, fork }) => (
  <>
    <p role="status">Session ready · {fork.messageCount} messages.</p>
    <Link className="button button-quiet" href={piForkDownloadPath(ticketKey, fork.id)} download>
      Download session
    </Link>
    <p className="pi-fork-help">
      The download stays unchanged when you continue in Pi. Review it for sensitive content before
      sharing.
    </p>
  </>
);

type PiForkCommandSectionProps = Pick<PiForkPanelProps, 'copyStatus' | 'onCopy'> & {
  command: string;
};

const PiForkCommandSection: FC<PiForkCommandSectionProps> = ({ command, copyStatus, onCopy }) => (
  <section className="pi-fork-command" aria-label="Resume in Pi">
    <p>{PI_FORK_WORDS.run}</p>
    <TextField isReadOnly value={command} className="pi-fork-command-field">
      <Label>Resume command</Label>
      <TextArea rows={4} />
    </TextField>
    <Button className="button" onPress={() => onCopy(command)}>
      <Copy size={17} />
      Copy command
    </Button>
    {copyStatus === 'copied' && <p role="status">Copied. Run it in your terminal.</p>}
    {copyStatus === 'manual' && (
      <p role="status">Clipboard unavailable. Select and copy the command above.</p>
    )}
    <p className="pi-fork-help">{PI_FORK_WORDS.separate}</p>
    <p className="pi-fork-warning">{PI_FORK_WORDS.checkout}</p>
  </section>
);

const forkLabel = ({ busy, error, fork }: Pick<PiForkPanelProps, 'busy' | 'error' | 'fork'>) => {
  if (busy) return 'Preparing…';

  if (error) return 'Try again';

  return fork ? 'Fork again' : 'Create Pi session';
};

export const PiForkPanel: FC<PiForkPanelProps> = ({
  ticketKey,
  fork,
  copyStatus,
  busy,
  error,
  onFork,
  onCopy,
}) => (
  <div className="pi-fork-content">
    <PiForkIntro />
    <Button className="button" onPress={onFork} isDisabled={busy}>
      <GitFork size={17} />
      {forkLabel({ busy, error, fork })}
    </Button>
    {fork && (
      <>
        <PiForkDownload ticketKey={ticketKey} fork={fork} />
        <PiForkCommandSection command={fork.command} copyStatus={copyStatus} onCopy={onCopy} />
      </>
    )}
    {error && <ErrorNotice>{error}</ErrorNotice>}
  </div>
);
