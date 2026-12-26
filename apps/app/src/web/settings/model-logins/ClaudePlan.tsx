import { CLAUDE_PLAN } from '@visor/shared/setup/provider-copy';
import { errorText } from '@visor/ui/api';
import { IconButton } from '@visor/ui/controls/controls';
import { copyText } from '@visor/ui/controls/useCopy';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Copy, RefreshCw } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useCheckClaudeCode } from './api';
import '~/web/shared/assets/setup-controls.css';

const Command: FC<{ command: string; label: string }> = ({ command, label }) => (
  <span className="setup-command">
    <code>{command}</code>
    <IconButton label={label} onPress={() => void copyText(command)}>
      <Copy size={14} />
    </IconButton>
  </span>
);

export const ClaudePlan: FC<{ onSignedIn: () => void }> = ({ onSignedIn }) => {
  const check = useCheckClaudeCode();

  return (
    <div className="provider-plan">
      <p>{CLAUDE_PLAN.about}</p>
      <ol className="setup-login-steps">
        <li>
          <span>{CLAUDE_PLAN.install}</span>
          <Command command={CLAUDE_PLAN.installCommand} label="Copy the install command" />
        </li>
        <li>
          <span>{CLAUDE_PLAN.signIn}</span>
          <Command command={CLAUDE_PLAN.command} label="Copy the sign-in command" />
        </li>
        <li>
          <span>{CLAUDE_PLAN.after}</span>
        </li>
      </ol>
      <footer>
        <span role="status">{check.data === false && CLAUDE_PLAN.missing}</span>
        <Button
          className="button"
          isDisabled={check.isPending}
          onPress={() =>
            check.mutate(undefined, { onSuccess: (signedIn) => signedIn && onSignedIn() })
          }
        >
          <RefreshCw size={16} aria-hidden="true" />
          Check again
        </Button>
      </footer>
      {check.error && <ErrorNotice>{errorText(check.error)}</ErrorNotice>}
    </div>
  );
};
