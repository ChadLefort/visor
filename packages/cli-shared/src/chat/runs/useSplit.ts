import type { AgentChoice, ConversationSnapshot } from '@visor/shared/chats/conversation';
import { worksInVm } from '@visor/shared/chats/ticket';
import { modelReference } from '@visor/shared/models/model-options';
import { heldStart } from '@visor/shared/workflow/held-start';
import { onInstance, SplitLinesSchema } from '@visor/shared/workflow/orchestration';
import type { SplitLine } from '@visor/shared/workflow/orchestration';
import { addLine, changeLine, linesProblem } from '@visor/shared/workflow/split-lines';

import { useModelNames } from '../agents/useAgentModel';
import type { ConversationActions } from '../backend/actions';
import { useProjects } from '../backend/live';
import { useProposalDraft } from '../dock/useProposalDraft';
import { useChat } from '../screen/store';
import { GONE_EDITOR } from '../window/editor';
import type { Editor } from '../window/editor';
import { partFrom, partPlan } from './part-plan';
import { useLinked } from './useInstances';
import { useLineReadiness } from './useLineReadiness';
import { useRunWorkflows } from './useRunWorkflows';

const signature = (lines: readonly SplitLine[]) =>
  JSON.stringify(SplitLinesSchema.safeParse(lines).data ?? lines);

export const partRow = (id: string) => `part:${id}`;

const useParts = ({ ticket, split, agent }: ConversationSnapshot, actions: ConversationActions) => {
  const proposed = split?.proposal?.lines ?? [];

  const { edit, change, begin, problem } = useProposalDraft({
    id: `split-${ticket.key}`,
    proposed,
    signature,
    problemOf: linesProblem,
    save: actions.saveSplit,
    start: actions.startSplit,
  });

  return {
    lines: proposed.length ? edit : proposed,
    change,
    begin,
    problem,
    chat: split?.mode === 'chat',
    started: split?.runs ?? [],
    home: ticket.repository,
    agent,
  };
};

type LineWordsOptions = {
  lines: readonly SplitLine[];
  home: string | undefined;
  chat: boolean;
  inVm: boolean;
};

const useLineWords = ({ lines, home, chat, inVm }: LineWordsOptions) => {
  const wanted = lines.length > 0;
  const workflows = useRunWorkflows(wanted);
  const projects = useProjects();
  const { self, mentioned: others, nameOf } = useLinked(wanted, inVm);
  const readiness = useLineReadiness({ lines, home, nameOf });
  const modelName = useModelNames(lines.some(({ model }) => model));

  const place = (line: SplitLine) => others.find(({ url }) => url === line.instance);

  return {
    workflows,
    projects,
    linked: others.length > 0,
    readiness,
    held: heldStart(lines, readiness),
    plan: (line: SplitLine) => partPlan(line, { workflows, home, chat }),
    place: (line: SplitLine) => place(line)?.name ?? self?.name ?? 'This computer',
    onPlace: (line: SplitLine) => onInstance(place(line)),
    project: (line: SplitLine) =>
      projects.find(({ path }) => path === (line.project ?? home))?.name ?? 'This directory',
    model: ({ model }: SplitLine, agent: AgentChoice) =>
      model
        ? {
            name: modelName(modelReference(model.provider, model.modelId)),
            level: model.thinkingLevel,
          }
        : { name: agent.model.name, level: agent.thinkingLevel },
  };
};

export const useSplit = (snapshot: ConversationSnapshot, actions: ConversationActions) => {
  const select = useChat((state) => state.select);
  const parts = useParts(snapshot, actions);
  const { lines, change, started, home, chat } = parts;
  const words = useLineWords({ lines, home, chat, inVm: worksInVm(snapshot.ticket) });

  const editor = (id?: string): Editor => {
    const at = lines.findIndex((line) => line.id === id);
    const taken = started.map(({ line }) => line);

    if (!lines.length || (id && at < 0)) return GONE_EDITOR;

    return {
      label: at < 0 ? 'New part' : `Part ${at + 1} of ${lines.length}`,
      tip: 'The first line is its title, the rest its brief.',
      placeholder: 'Title, then what this part does on the lines under it...',
      save: (text) => {
        const next =
          at < 0 || !id
            ? addLine(lines, partFrom(text), taken)
            : changeLine(lines, id, partFrom(text));

        const saved = change(next);
        const written = at < 0 ? next.at(-1)?.id : id;

        if (saved && written) select('dock', partRow(written));

        return saved;
      },
    };
  };

  return { ...parts, ...words, editor };
};

export type SplitDraft = ReturnType<typeof useSplit>;
