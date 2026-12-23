import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { actionVerb, AGENT_ASK } from '@visor/shared/git/action-words';

import { confirmLines, confirmTitle } from './confirm-body';
import type { Asking } from './useAsking';
import type { Git } from './useGit';

const CANCEL = 'cancel';

const cancel = (label: string): PickerItem => ({ id: CANCEL, label, run: () => {} });

const choicesFor = (asking: Asking, { run, confirm }: Git): PickerItem[] => {
  if (asking.kind === 'failed') {
    const { retry } = asking;

    return [
      ...(retry ? [{ id: 'retry', label: 'Retry', run: () => run(retry) }] : []),
      cancel('Close'),
    ];
  }

  if (asking.kind === 'agent') {
    return [{ id: 'confirm', label: AGENT_ASK.confirm, run: confirm }, cancel('Cancel')];
  }

  const { action, preview } = asking;

  if (!preview) return [cancel('Cancel')];

  const { refused, alternatives } = preview;

  return [
    ...(refused ? [] : [{ id: 'confirm', label: actionVerb(action), run: confirm }]),
    ...alternatives.map((other) => ({
      id: other.label,
      label: other.label,
      run: () => run(other.action),
    })),
    cancel(refused && !alternatives.length ? 'Close' : 'Cancel'),
  ];
};

export const GitConfirm = ({ git }: { git: Git }) => {
  const { asking } = git;

  if (!asking) return null;

  const stage = asking.kind === 'preview' && !asking.preview ? 'checking' : 'ready';

  return (
    <Picker
      key={`${asking.kind} ${stage}`}
      title={confirmTitle(asking)}
      note={confirmLines(asking)}
      wide
      searchable={false}
      initial={CANCEL}
      empty=""
      items={choicesFor(asking, git)}
    />
  );
};
