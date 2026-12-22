import { useToast } from '@visor/cli-shared/components/Toast';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { modelReference } from '@visor/shared/models/model-options';
import { onInstance } from '@visor/shared/workflow/orchestration';
import type { Run } from '@visor/shared/workflow/orchestration';
import { canStopRun, runStatus, withAddRun } from '@visor/shared/workflow/runs';

import { useModelNames } from '../agents/useAgentModel';
import type { ConversationActions } from '../backend/actions';
import { useProjects } from '../backend/live';
import { useRun } from '../conversation/useRun';
import type { DockList, DockRow } from '../dock/dock-list';
import { useChat, useChatStore } from '../screen/store';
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

const useRunKeys = (combinable: readonly string[], actions: ConversationActions) => {
  const store = useChatStore();
  const attempt = useRun();
  const { toast } = useToast();
  const { open } = store.getState();

  const combine = () => open('combine');

  const add = () => {
    const { key = '', drafts, draft, write } = store.getState();

    draft(key, withAddRun(drafts[key] ?? ''));
    write();
  };

  const keys = (run: Run) => ({
    c: () => {
      if (run.carryOn) open('carry-on', run.key);
      else toast("This run hasn't handed back yet.", 'info');
    },
    m: () => {
      if (canStopRun(run)) open('move-run', run.key);
      else toast('This run has already ended.', 'info');
    },
    x: () => {
      if (canStopRun(run)) attempt(() => actions.stopRun(run.key));
    },
    b: () => {
      if (combinable.length > 1) combine();
      else toast('Two runs need to hand back first.', 'info');
    },
    a: add,
  });

  return { keys, combine, add };
};

export const useRunList = (
  { ticket, split }: ConversationSnapshot,
  actions: ConversationActions,
  width: number,
): DockList | undefined => {
  const runs = split?.runs ?? [];
  const combinable = split?.combinable ?? [];
  const openRun = useOpenRun();
  const chosen = useChat((state) => state.selected.dock);
  const words = useRunWords(runs, ticket.repository, width);
  const { keys, combine, add } = useRunKeys(combinable, actions);
  const waiting = runs.filter(({ state }) => state === 'waiting').length;
  const picked = runs.find(({ key }) => runRow(key) === chosen) ?? runs[0];

  if (!picked) return undefined;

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
    open: () => openRun(run),
    keys: keys(run),
  });

  return {
    id: 'runs',
    title: 'Runs',
    detail: String(runs.length),
    alert: waiting ? `${waiting} ${waiting === 1 ? 'needs' : 'need'} you` : undefined,
    open: true,
    tips: [
      { key: 'enter', label: 'Open' },
      ...(picked.carryOn ? [{ key: 'c', label: 'Carry on' }] : []),
      ...(canStopRun(picked)
        ? [
            { key: 'm', label: 'Move' },
            { key: 'x', label: 'Stop' },
          ]
        : []),
      ...(combinable.length > 1 ? [{ key: 'b', label: 'Combine', run: combine }] : []),
      { key: 'a', label: 'Add a run', run: add },
    ],
    rows: runs.map(rowOf),
  };
};
