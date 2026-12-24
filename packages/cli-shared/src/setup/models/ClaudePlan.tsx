import { useCopy } from '@visor/cli-shared/hooks/useCopy';
import { closePopup } from '@visor/cli-shared/popup/page-popups';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { CLAUDE_PLAN } from '@visor/shared/setup/provider-copy';

type ClaudePlanProps = { onCheck: () => Promise<unknown> };

export const ClaudePlan = ({ onCheck }: ClaudePlanProps) => {
  const copy = useCopy();

  return (
    <Picker
      title={CLAUDE_PLAN.title}
      wide
      searchable={false}
      note={[
        { text: CLAUDE_PLAN.about, tone: 'secondary' },
        { text: `1. ${CLAUDE_PLAN.install}`, tone: 'text' },
        { text: `2. ${CLAUDE_PLAN.signIn}`, tone: 'text' },
        { text: `   ${CLAUDE_PLAN.command}`, tone: 'secondary' },
        { text: `3. ${CLAUDE_PLAN.after}`, tone: 'text' },
      ]}
      items={[
        {
          id: 'copy',
          label: 'Copy the command',
          key: 'c',
          run: () => copy(CLAUDE_PLAN.command),
        },
        {
          id: 'check',
          label: 'Check again',
          key: 'r',
          run: () => {
            closePopup();
            void onCheck();
          },
        },
      ]}
      empty=""
      onLeave={closePopup}
    />
  );
};
