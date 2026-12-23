import type { ShellCommand } from '@visor/shared/terminal/shell-command';
import { toast } from '@visor/ui/toasts/toast';
import { Button } from 'react-aria-components';

import { CodeOutput } from '~/web/shared/markdown/CodeOutput';

import { useStopShell } from '../shell-commands';
import '../assets/shell-command.css';

type ShellCommandEntryProps = { command: ShellCommand; ticketKey?: string };

export const ShellCommandEntry: React.FC<ShellCommandEntryProps> = ({ command, ticketKey }) => {
  const stop = useStopShell(ticketKey ?? '');

  return (
    <div className="shell-command">
      <CodeOutput text={command.command} language="bash" />
      <div className="shell-command-status">
        {!command.shared && <span className="badge">Not shared</span>}
        <span>
          {command.status === 'running'
            ? 'Running'
            : command.status === 'stopped'
              ? 'Stopped'
              : command.status === 'failed'
                ? 'Failed'
                : command.exitCode === null
                  ? 'Done'
                  : `Exit ${command.exitCode}`}
        </span>
        <span>{(command.durationMs / 1000).toFixed(1)}s</span>
        {command.status === 'running' && ticketKey && (
          <Button
            className="button button-quiet"
            onPress={() =>
              stop.mutate(command.requestId, {
                onError: (error) => toast.error("Couldn't stop the command", { error }),
              })
            }
            isDisabled={stop.isPending}
          >
            Stop command
          </Button>
        )}
      </div>
      <details className="payload-details">
        <summary>Output{command.truncated ? ' (earlier output truncated)' : ''}</summary>
        <CodeOutput text={command.output} language="ansi" plain={command.status === 'running'} />
      </details>
    </div>
  );
};
