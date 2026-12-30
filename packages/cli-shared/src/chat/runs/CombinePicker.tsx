import { useRun } from '@visor/cli-shared/hooks/useRun';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { defaultStopsAfter } from '@visor/shared/workflow/orchestration';
import type { Run } from '@visor/shared/workflow/orchestration';
import { enabledStages } from '@visor/shared/workflow/workflow-config';
import { useState } from 'react';

import type { ConversationActions } from '../backend/actions';
import { useChat } from '../screen/store';
import { StopPicker } from './StopPicker';
import { useRunWorkflows } from './useRunWorkflows';

const Tick = ({ on }: { on: boolean }) => {
  const hex = useHex();

  return <span fg={on ? hex.success : hex.muted}>{on ? icons.checkmark : icons.circle}</span>;
};

type CombinePickerProps = { runs: readonly Run[]; actions: ConversationActions };

const useStops = (project?: string) => {
  const workflows = useRunWorkflows(true);
  const [chosen, setChosen] = useState<string>();
  const workflow = workflows?.of(workflows.projectWorkflow(project));
  const stops = workflow ? enabledStages(workflow) : [];
  const after = chosen ?? (workflow && defaultStopsAfter(workflow));

  return { stops, stop: stops.find(({ id }) => id === after), chosen, setChosen };
};

export const CombinePicker = ({ runs, actions }: CombinePickerProps) => {
  const attempt = useRun();
  const open = useChat((state) => state.open);
  const [unticked, setUnticked] = useState<readonly string[]>([]);
  const [stopping, setStopping] = useState(false);
  const { stops, stop, chosen, setChosen } = useStops(runs[0]?.project);
  const ticked = runs.filter(({ key }) => !unticked.includes(key)).map(({ key }) => key);
  const back = () => setStopping(false);

  if (stopping) {
    return (
      <StopPicker
        about="The combined run"
        stops={stops}
        stop={stop}
        onPick={(id) => {
          setChosen(id);
          back();
        }}
        onLeave={back}
      />
    );
  }

  const toggle = (key: string) =>
    setUnticked(
      unticked.includes(key) ? unticked.filter((each) => each !== key) : [...unticked, key],
    );

  const combine = () => {
    if (ticked.length < 2) return;

    open();
    attempt(() => actions.combineRuns({ runs: ticked, stopsAfter: chosen }));
  };

  const ending = stop ? `, and stop after ${stop.name}` : '';

  return (
    <Picker
      title="Combine into one stack"
      about="In this order"
      wide
      searchable={false}
      initial="combine"
      empty=""
      onLeave={() => open()}
      items={[
        ...runs.map(({ key, title, branch }) => ({
          id: key,
          label: title,
          detail: branch,
          mark: <Tick on={ticked.includes(key)} />,
          run: () => toggle(key),
        })),
        ...(stop
          ? [
              {
                id: 'stop',
                label: 'Stops after',
                detail: stop.name,
                run: () => setStopping(true),
              },
            ]
          : []),
        {
          id: 'combine',
          label: ticked.length < 2 ? 'Tick two runs or more' : `Combine${ending}`,
          run: combine,
        },
      ]}
    />
  );
};
