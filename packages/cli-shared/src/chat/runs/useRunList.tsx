import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import type { Move, PaneMove } from '@visor/cli-shared/navigation/moves';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { worksInVm } from '@visor/shared/chats/ticket';
import { modelReference } from '@visor/shared/models/model-options';
import { onInstance } from '@visor/shared/workflow/orchestration';
import type { Run } from '@visor/shared/workflow/orchestration';
import { canStopRun, runStatus, withAddRun } from '@visor/shared/workflow/runs';

import { useModelNames } from '../agents/useAgentModel';
import type { ConversationActions } from '../backend/actions';
import { useProjects } from '../backend/live';
import type { DockList, DockRow } from '../dock/dock-list';
import { useChatStore } from '../screen/store';
import { runRow } from './run-row';
import { RUN_LOOKS, RunMark } from './RunMark';
import { useOpenRun } from './useOpenRun';
import { useRunWorkflows } from './useRunWorkflows';

const WIDE = 90;

const useRunWords = (runs: readonly Run[], home: string | undefined, width: number) => {
  const workflows = useRunWorkflows(runs.some(({ stopsAfter }) => stopsAfter));
  const projects = useProjects();
  const modelName = useModelNames(runs.some(({ model }) => model));

  const project = (run: Run) =>
    run.project && run.project !== home
      ? projects.find(({ path }) => path === run.project)?.name
      : undefined;

  const stage = (run: Run) => {
    const after = workflows?.stops(run)?.after;

    if (run.state === 'handed-back' && run.stoppedAt && after) return `Stopped after ${after}`;

    const stops = after && width >= WIDE ? `, stops after ${after}` : '';

    return `${run.stage ?? ''}${onInstance(run.instance)}${stops}`.trim();
  };

  return {
    where: (run: Run) => [project(run), stage(run)].filter(Boolean).join(' · '),
    model: ({ model }: Run) =>
      model
        ? [modelName(modelReference(model.provider, model.modelId)), model.thinkingLevel]
            .filter(Boolean)
            .join(' ')
        : '',
  };
};

const useRunMoves = (
  { ticket, split }: ConversationSnapshot,
  actions: ConversationActions,
): ((run: Run) => PaneMove[]) => {
  const combinable = split?.combinable ?? [];
  const store = useChatStore();
  const attempt = useRun();
  const { toast } = useToast();
  const openRun = useOpenRun();
  const { open } = store.getState();

  const offer = (move: Move, ready: boolean | undefined, why: string): PaneMove =>
    ready ? move : { key: move.key, run: () => toast(why, 'info') };

  const add = () => {
    const { key = '', drafts, draft, write } = store.getState();

    draft(key, withAddRun(drafts[key] ?? ''));
    write();
  };

  return (run) => [
    { key: 'enter', label: 'Open', run: () => openRun(run) },
    offer(
      { key: 'c', label: 'Carry on', run: () => open('carry-on', run.key) },
      run.carryOn !== undefined,
      "This run hasn't handed back yet.",
    ),
    ...(worksInVm(ticket)
      ? []
      : [
          offer(
            { key: 'm', label: 'Move', run: () => open('move-run', run.key) },
            canStopRun(run),
            'This run has already ended.',
          ),
        ]),
    ...(canStopRun(run)
      ? [{ key: 'x', label: 'Stop', run: () => attempt(() => actions.stopRun(run.key)) }]
      : []),
    offer(
      { key: 'b', label: 'Combine', run: () => open('combine') },
      combinable.length > 1,
      'Two runs need to hand back first.',
    ),
    { key: 'a', label: 'Add a run', run: add },
  ];
};

export const useRunList = (
  snapshot: ConversationSnapshot,
  actions: ConversationActions,
  width: number,
): DockList | undefined => {
  const { ticket, split } = snapshot;
  const runs = split?.runs ?? [];
  const words = useRunWords(runs, ticket.repository, width);
  const movesOf = useRunMoves(snapshot, actions);
  const waiting = runs.filter(({ state }) => state === 'waiting').length;

  if (!runs.length) return undefined;

  const rowOf = (run: Run): DockRow => ({
    id: runRow(run.key),
    mark: <RunMark state={run.state} />,
    cells: [
      { text: run.title, color: 'text', lit: true },
      { text: words.where(run) },
      { text: words.model(run), color: 'purple' },
    ],
    end: [
      { text: runStatus(run).label, color: RUN_LOOKS[run.state].color },
      { text: ' →', color: 'muted' },
    ],
    about: run.note ? { text: run.note } : undefined,
    moves: movesOf(run),
  });

  return {
    id: 'runs',
    title: 'Runs',
    detail: String(runs.length),
    alert: waiting ? `${waiting} ${waiting === 1 ? 'needs' : 'need'} you` : undefined,
    open: true,
    rows: runs.map(rowOf),
  };
};
