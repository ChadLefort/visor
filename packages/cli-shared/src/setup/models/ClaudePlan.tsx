import { useCopy } from '@visor/cli-shared/hooks/useCopy';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { CLAUDE_PLAN } from '@visor/shared/setup/provider-copy';
import { useState } from 'react';

import { useCheckClaudeCode } from './useLogins';

type ClaudePlanProps = { onLeave: (done?: boolean) => void };

export const ClaudePlan = ({ onLeave }: ClaudePlanProps) => {
  const copy = useCopy();
  const run = useRun();
  const check = useCheckClaudeCode();
  const [missing, setMissing] = useState(false);

  return (
    <Picker
      title={CLAUDE_PLAN.title}
      wide
      searchable={false}
      note={[
        { text: CLAUDE_PLAN.about, tone: 'secondary' },
        { text: `1. ${CLAUDE_PLAN.install}`, tone: 'text' },
        { text: `   ${CLAUDE_PLAN.installCommand}`, tone: 'secondary' },
        { text: `2. ${CLAUDE_PLAN.signIn}`, tone: 'text' },
        { text: `   ${CLAUDE_PLAN.command}`, tone: 'secondary' },
        { text: `3. ${CLAUDE_PLAN.after}`, tone: 'text' },
        ...(missing ? [{ text: CLAUDE_PLAN.missing, tone: 'error' as const }] : []),
      ]}
      items={[
        {
          id: 'copy',
          label: 'Copy the sign-in command',
          key: 'c',
          run: () => copy(CLAUDE_PLAN.command),
        },
        {
          id: 'copy-install',
          label: 'Copy the install command',
          key: 'i',
          run: () => copy(CLAUDE_PLAN.installCommand),
        },
        {
          id: 'check',
          label: 'Check again',
          key: 'r',
          run: () =>
            run(async () => {
              setMissing(false);

              if (await check()) onLeave(true);
              else setMissing(true);
            }),
        },
      ]}
      empty=""
      onLeave={() => onLeave()}
    />
  );
};
