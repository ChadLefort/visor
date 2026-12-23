import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ApplyCouncil, CouncilRun } from '@visor/shared/agents/council';
import { memberTitle } from '@visor/shared/agents/council';
import { changedWorkers, CHOICE_LABELS } from '@visor/shared/agents/council-progress';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { useState } from 'react';

import type { ConversationActions } from '../backend/actions';
import { heldButton } from '../dock/dock-list';
import type { DockList } from '../dock/dock-list';
import { useChat } from '../screen/store';

type Landing = {
  id: string;
  label: string;
  apply: string;
  about: string;
  pick: ApplyCouncil;
  agent?: string;
};

const landingsOf = (run: CouncilRun): Landing[] => [
  {
    id: 'land:plan',
    label: CHOICE_LABELS.plan,
    apply: 'Apply the plan',
    about: '',
    pick: { choice: 'plan' },
  },
  ...changedWorkers(run).map((worker) => ({
    id: `land:${worker.number}`,
    label: `${memberTitle(worker)} as it is`,
    apply: `Apply ${memberTitle(worker)}`,
    about: worker.diff ? `+${worker.diff.added} -${worker.diff.removed}` : '',
    pick: { choice: 'worker' as const, worker: worker.number },
    agent: worker.agent,
  })),
  {
    id: 'land:none',
    label: CHOICE_LABELS.none,
    apply: 'Apply none',
    about: 'Leaves your branch alone',
    pick: { choice: 'none' },
  },
];

type LandingOptions = {
  run?: CouncilRun;
  agents: readonly StageAgentProgress[];
  branch?: string;
  actions: ConversationActions;
};

export const useLandingList = ({
  run,
  agents,
  branch = 'this branch',
  actions,
}: LandingOptions): DockList | undefined => {
  const attempt = useRun();
  const { toast } = useToast();
  const openAgent = useChat((state) => state.openAgent);
  const [chosen, setChosen] = useState<{ run: string; id: string }>();

  if (run?.phase !== 'decide') return undefined;

  const landings = landingsOf(run);
  const own = chosen?.run === run.id ? chosen.id : undefined;
  const picked = landings.find(({ id }) => id === own) ?? landings[0];
  const busy = run.decision?.state === 'running';

  const apply = () => {
    if (picked) attempt(() => actions.applyCouncil(run.id, picked.pick));
  };

  return {
    id: 'landing',
    title: `Pick what lands on ${branch}`,
    icon: icons.robot,
    tone: 'blue',
    problem: run.decision?.state === 'failed' ? run.decision.error : undefined,
    button:
      picked &&
      (busy
        ? heldButton(picked.apply, () => toast('Still applying the last pick.', 'info'))
        : { label: picked.apply, hint: 'Apply', run: apply }),
    ask: 'Pick what to apply, or say what to change...',
    open: true,
    rows: landings.map(({ id, label, about, agent }) => {
      const on = id === picked?.id;
      const worker = agents.find((each) => each.id === agent);

      return {
        id,
        cells: [
          { text: `${on ? '●' : '○'}  ${label}`, color: on ? 'primary' : 'text', lit: true },
          { text: about },
        ],
        moves: [
          { key: 'enter', label: 'Pick', run: () => setChosen({ run: run.id, id }) },
          ...(worker ? [{ key: 'd', label: 'See its work', run: () => openAgent(worker.id) }] : []),
        ],
      };
    }),
  };
};
