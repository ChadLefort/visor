import { useRun } from '@visor/cli-shared/hooks/useRun';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Run } from '@visor/shared/workflow/orchestration';
import { NO_LATER_STAGE } from '@visor/shared/workflow/runs';

import type { ConversationActions } from '../backend/actions';
import { useChat } from '../screen/store';
import { CombinePicker } from './CombinePicker';
import { PlacePicker } from './PlacePicker';

type RunPickersProps = { snapshot: ConversationSnapshot; actions: ConversationActions };

type CarryOnProps = { run: Run; actions: ConversationActions };

const CarryOnPicker = ({ run, actions }: CarryOnProps) => {
  const attempt = useRun();
  const later = run.carryOn ?? [];

  return (
    <Picker
      title="Carry on to"
      about={run.title}
      searchable={false}
      initial={later.at(-1)?.id}
      empty={NO_LATER_STAGE}
      items={later.map(({ id, name }) => ({
        id,
        label: name,
        run: () => attempt(() => actions.carryOnRun(run.key, id)),
      }))}
    />
  );
};

export const RunPickers = ({ snapshot, actions }: RunPickersProps) => {
  const attempt = useRun();
  const overlay = useChat((state) => state.overlay);
  const target = useChat((state) => state.target);
  const { split, ticket } = snapshot;
  const runs = split?.runs ?? [];
  const run = runs.find(({ key }) => key === target);

  if (overlay === 'combine') {
    const combinable = runs.filter(({ key }) => split?.combinable?.includes(key));

    return <CombinePicker runs={combinable} actions={actions} />;
  }

  if (!run) return null;

  if (overlay === 'carry-on') return <CarryOnPicker run={run} actions={actions} />;

  return overlay === 'move-run' ? (
    <PlacePicker
      title="Move to another Visor"
      about={run.title}
      project={run.project ?? ticket.repository}
      used={run.instance?.url}
      leaving
      onPick={(instance) => {
        if (instance) attempt(() => actions.moveRun(run.key, instance));
      }}
    />
  ) : null;
};
