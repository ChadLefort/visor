import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type { Conversation, ConversationId, Task, TaskId } from '@earendil-works/pi-durable';
import { COUNCIL_STALE, CouncilLineupSchema, memberTitle } from '@visor/shared/agents/council';
import type {
  CouncilLineup,
  CouncilOutcome,
  CouncilSlot,
  EditCouncil,
  SlotNote,
} from '@visor/shared/agents/council';
import { councilWorking } from '@visor/shared/agents/council-progress';
import { hasStages, runsOffHost } from '@visor/shared/chats/ticket';
import { modelReference } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';
import { stageRefusal } from '@visor/shared/workflow/workflow-policy';

import { projectDirectories } from '~/server/chats/projects';
import { requireProject } from '~/server/repositories/repositories';
import { durableId } from '~/server/runtime/durable-ids';
import { startBackgroundTask } from '~/server/runtime/harness';
import { offerTools } from '~/server/runtime/offer-tools';
import { requireVmModel } from '~/server/vm-visors/require-model';
import { ItemDoc, markChanged, requireItem, WORKFLOW_ENTRY } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { itemWorkflow } from '~/server/workflow/item-workflow';
import { readWords } from '~/server/workflow/owners-word';
import { workflowContext } from '~/server/workflow/transitions';

import { publicDefinition } from './catalog';
import {
  coordinatorRef,
  coordinatorTask,
  markStopped,
  workingCouncil,
  worksOnItsOwn,
} from './coordinator';
import type { CoordinatorInput } from './coordinator';
import { CouncilDoc, findRun } from './documents';
import type { StoredCouncilRun, StoredMember, StoredProposal } from './documents';
import {
  checkLineup,
  conversationSources,
  lineupHere,
  lineupSlots,
  projectSources,
} from './sources';
import type { ConversationSources, CouncilDependencies, SlotProblem } from './sources';
import { readCouncil } from './view';
import { removeReadWorktrees } from './worktrees';

export type StageProposal = { id: string; stage: string };

const stale = () => new RequestError('stale', COUNCIL_STALE);

// A plain copy of a lineup, also of one read in a commit, whose document objects can't be cloned.
const lineupCopy = (lineup: CouncilLineup) => CouncilLineupSchema.parse(lineup);

const conversationOf = (dependencies: CouncilDependencies, key: string) =>
  dependencies.engine().conversationFor(key);

export const listProjectCouncils = async (
  dependencies: CouncilDependencies,
  project: string | undefined,
) => {
  const directory = project
    ? requireProject(
        await projectDirectories(dependencies.harness(), dependencies.root(), dependencies.context),
        project,
      )
    : undefined;

  return (
    await projectSources(dependencies, directory ? { workspace: directory } : {})
  ).councils.map(publicDefinition);
};

export const listAllCouncils = async (dependencies: CouncilDependencies) => {
  const directories = await projectDirectories(
    dependencies.harness(),
    dependencies.root(),
    dependencies.context,
  );

  const lists = await Promise.all(
    [{}, ...directories.map((workspace) => ({ workspace }))].map((scope) =>
      projectSources(dependencies, scope),
    ),
  );

  const councils = lists.flatMap((list) => list.councils);

  return councils
    .filter(
      (council, index) => councils.findIndex((other) => other.name === council.name) === index,
    )
    .map(publicDefinition);
};

export const listCouncils = async (dependencies: CouncilDependencies, key: string) => {
  const conversation = await conversationOf(dependencies, key);

  return (await conversationSources(dependencies, conversation.id)).councils.map(publicDefinition);
};

const noted = (notes: SlotNote[]) => (notes.length ? { notes } : {});

const leftOutOf = ({ notes = [] }: Pick<StoredProposal, 'notes'>) =>
  notes.filter(({ slot }) => !slot).map(({ note }) => ({ note }));

export const proposeCouncil = async (
  dependencies: CouncilDependencies,
  id: ConversationId,
  name: string,
  request: string,
  read?: ConversationSources,
  stage?: StageProposal,
): Promise<CouncilOutcome> => {
  const sources = read ?? (await conversationSources(dependencies, id));

  const entry = sources.councils.find(
    (council) => council.name.toLowerCase() === name.toLowerCase(),
  );

  if (!entry?.lineup) return 'missing';

  if (!request.trim()) return 'empty';

  const models = await dependencies.models();
  const { lineup, problems, notes } = await lineupHere(models, entry.lineup, sources);

  const proposal: StoredProposal = {
    id: stage?.id ?? randomUUID(),
    ...(stage ? { stage: stage.stage } : {}),
    council: entry.name,
    request: request.trim(),
    lineup,
    problems,
    ...noted(notes),
    body: entry.body,
    path: entry.path,
  };

  const conversation = await dependencies.harness().conversation(id, dependencies.context);

  if (!conversation) throw new RequestError('not-found', 'Conversation not found.');

  return conversation.commit(async (tx) => {
    const doc = await tx.doc(CouncilDoc, id);

    if (doc.proposal?.id === proposal.id || doc.runs.some((run) => run.id === proposal.id)) {
      return 'proposed';
    }

    if (await workingCouncil(tx, id)) return 'busy';

    doc.proposal = structuredClone(proposal);

    if (stage) {
      const { item } = await tx.doc(ItemDoc, id);

      if (item) delete item.councilAwaitsWorktree;
    }

    await markChanged(tx, id);

    return 'proposed';
  }, dependencies.context);
};

const refusePicked = (before: CouncilLineup, after: CouncilLineup) => {
  const had = new Map(lineupSlots(before).map(({ id, model }) => [id, model]));

  for (const { id, model } of lineupSlots(after)) {
    const kept = had.get(id);

    if (kept?.provider !== model?.provider || kept?.modelId !== model?.modelId) {
      requireVmModel(model);
    }
  }
};

export const editCouncil = async (
  dependencies: CouncilDependencies,
  key: string,
  input: EditCouncil,
) => {
  const conversation = await conversationOf(dependencies, key);
  const sources = await conversationSources(dependencies, conversation.id);
  const { problems, notes } = await checkLineup(await dependencies.models(), input.lineup, sources);

  await conversation.commit(async (tx) => {
    const { proposal } = await tx.doc(CouncilDoc, conversation.id);

    if (proposal?.id !== input.id) throw stale();

    if (sources.inVm) refusePicked(proposal.lineup, input.lineup);

    proposal.request = input.request;
    proposal.lineup = lineupCopy(input.lineup);
    proposal.problems = problems;
    proposal.notes = [...leftOutOf(proposal), ...notes];
  }, dependencies.context);

  return readCouncil(dependencies, conversation.id);
};

const tellDismissed = async (
  dependencies: CouncilDependencies,
  conversation: Conversation,
  { id, council, stage }: Pick<StoredProposal, 'id' | 'council'> & { stage: string },
) => {
  await conversation.submit(
    {
      type: 'input',
      content: `The owner dismissed the ${council} council for this stage. Do the stage yourself.`,
      requestId: `council-dismissed:${id}`,
      whenBusy: 'followUp',
      entry: { kind: WORKFLOW_ENTRY, data: workflowContext(stage) },
    },
    dependencies.context,
  );
};

export const dismissCouncil = async (
  dependencies: CouncilDependencies,
  key: string,
  id: string,
) => {
  const conversation = await conversationOf(dependencies, key);

  const dismissed = await conversation.commit(async (tx) => {
    const doc = await tx.doc(CouncilDoc, conversation.id);

    if (doc.proposal && doc.proposal.id !== id) throw stale();

    const { proposal } = doc;

    delete doc.proposal;

    return proposal?.stage
      ? { id: proposal.id, council: proposal.council, stage: proposal.stage }
      : undefined;
  }, dependencies.context);

  if (dismissed) await tellDismissed(dependencies, conversation, dismissed);

  return readCouncil(dependencies, conversation.id);
};

type ReplacedSlots = Awaited<ReturnType<typeof checkLineup>>['replaced'];

const membersOf = (
  slots: readonly CouncilSlot[],
  role: StoredMember['role'],
  replaced: ReplacedSlots,
): StoredMember[] =>
  slots
    .flatMap((slot) => Array.from({ length: slot.count }, () => slot))
    .map((slot, index) => {
      const { model, thinkingLevel } = replaced.get(slot.id) ?? {
        model: slot.model,
        thinkingLevel: slot.model?.thinkingLevel,
      };

      return {
        role,
        number: index + 1,
        slot: slot.id,
        state: 'waiting',
        ...(slot.agent ? { agentName: slot.agent } : {}),
        ...(model ? { model: modelReference(model.provider, model.modelId) } : {}),
        ...(thinkingLevel ? { thinking: thinkingLevel } : {}),
      };
    });

const changesOf = (
  dependencies: CouncilDependencies,
  proposal: StoredProposal,
  workspace: string | undefined,
) =>
  proposal.lineup.mode === 'changes' && workspace
    ? { primary: workspace, patches: join(dependencies.patches, proposal.id) }
    : {};

const runOf = (
  proposal: StoredProposal,
  replaced: ReplacedSlots,
  now: number,
): StoredCouncilRun => ({
  id: proposal.id,
  council: proposal.council,
  request: proposal.request,
  mode: proposal.lineup.mode,
  phase: 'workers',
  members: [
    ...membersOf(proposal.lineup.workers, 'worker', replaced),
    ...membersOf(proposal.lineup.reviewers, 'reviewer', replaced),
  ],
  reviews: [],
  startedAt: now,
  body: proposal.body,
  path: proposal.path,
  lineup: lineupCopy(proposal.lineup),
});

const changesRefusal = async (dependencies: CouncilDependencies, item: StoredItem | undefined) => {
  if (runsOffHost(item?.workspaceRuntime)) {
    return "A council that makes changes can't run for work in a VM: its workers would install and run on your computer instead.";
  }

  if (!item?.workspace) return 'Prepare the worktree first, so the workers have something to copy.';

  if (!hasStages(item)) return undefined;

  const workflow = itemWorkflow(workflowLookup(await dependencies.readSettings()), item);

  return stageRefusal(item, 'mutate', workflow)
    ? 'A council that makes changes needs a stage that can change files, like Implement.'
    : undefined;
};

const refuseStart = (
  proposal: StoredProposal,
  sent: EditCouncil,
  problems: readonly SlotProblem[],
  refusal: string | undefined,
) => {
  if (proposal.id !== sent.id || proposal.request !== sent.request) throw stale();

  if (!isDeepStrictEqual(lineupCopy(proposal.lineup), lineupCopy(sent.lineup))) throw stale();

  const [problem] = [...proposal.problems, ...problems];

  if (problem) {
    throw new RequestError('invalid-request', `Fix the card first: ${problem.problem}`);
  }

  if (sent.lineup.mode === 'changes' && refusal) {
    throw new RequestError('invalid-request', refusal);
  }
};

export const START_REFUSED =
  "Only the owner starts a council, and they haven't written since this work or its last council started. Propose it instead: they start it from its card, or by telling you to.";

export const startCouncil = async <S extends { phase: string }, R, H extends object>(
  dependencies: CouncilDependencies,
  coordinator: Task<CoordinatorInput, S, R, H>,
  key: string,
  sent: EditCouncil,
  inWords = false,
) => {
  const conversation = await conversationOf(dependencies, key);
  const sources = await conversationSources(dependencies, conversation.id);

  const { problems, notes, replaced } = await checkLineup(
    await dependencies.models(),
    sent.lineup,
    sources,
  );

  const refusal = await changesRefusal(dependencies, sources.item);

  await conversation.commit(async (tx) => {
    const doc = await tx.doc(CouncilDoc, conversation.id);

    if (!doc.proposal && doc.runs.some((run) => run.id === sent.id)) return;

    if (!doc.proposal) throw stale();

    refuseStart(doc.proposal, sent, problems, refusal);

    const working = await workingCouncil(tx, conversation.id);

    if (working) {
      throw new RequestError(
        'invalid-request',
        `The ${working.council} council is still working. Start this one once it finishes.`,
      );
    }

    const words = await readWords(tx, await requireItem(tx, conversation.id));

    if (inWords && !words.asked) throw new RequestError('invalid-request', START_REFUSED);

    const run = {
      ...runOf(doc.proposal, replaced, Date.now()),
      ...changesOf(dependencies, doc.proposal, sources.item?.workspace),
      ...noted([...leftOutOf(doc.proposal), ...notes]),
    };

    run.coordinator = coordinatorRef(await startBackgroundTask(tx, coordinator, { run: run.id }));
    doc.runs.push(run);
    delete doc.proposal;
    await offerTools(tx, conversation.id, [TOOL_NAMES.council]);

    words.spend();
    await markChanged(tx, conversation.id);
  }, dependencies.context);

  return readCouncil(dependencies, conversation.id);
};

export const stopCouncil = async (
  dependencies: CouncilDependencies,
  key: string,
  runId: string,
) => {
  const conversation = await conversationOf(dependencies, key);
  const harness = dependencies.harness();
  const doc = await harness.snapshot(CouncilDoc, conversation.id, dependencies.context);
  const run = doc && findRun(doc.runs, runId);

  if (!run) {
    throw new RequestError('invalid-request', 'That council run is not part of this conversation.');
  }

  const task = coordinatorTask(run);

  if (task !== undefined && councilWorking(run)) {
    await harness.abortTask(task, dependencies.context);
  }

  await conversation.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, conversation.id)).runs, runId);

    if (stored && councilWorking(stored)) markStopped(stored, Date.now());
  }, dependencies.context);

  const stopped = await harness.snapshot(CouncilDoc, conversation.id, dependencies.context);
  const latest = stopped && findRun(stopped.runs, runId);

  if (latest) await removeReadWorktrees(latest);

  return readCouncil(dependencies, conversation.id);
};

export const stopCouncilMember = async (
  dependencies: CouncilDependencies,
  key: string,
  runId: string,
  title: string,
) => {
  const conversation = await conversationOf(dependencies, key);
  const harness = dependencies.harness();
  const doc = await harness.snapshot(CouncilDoc, conversation.id, dependencies.context);
  const run = doc && findRun(doc.runs, runId);

  if (!run || !worksOnItsOwn(run)) {
    throw new RequestError('invalid-request', 'That council is not working.');
  }

  const index = run.members.findIndex(
    (member) => memberTitle(member).toLowerCase() === title.trim().toLowerCase(),
  );

  const member = run.members[index];

  if (!member) {
    throw new RequestError(
      'invalid-request',
      `The ${run.council} council has no ${title}. Its members: ${run.members.map(memberTitle).join(', ')}.`,
    );
  }

  if (member.state !== 'running' && member.state !== 'waiting') {
    throw new RequestError(
      'invalid-request',
      `${memberTitle(member)} isn't working: it's ${member.state}.`,
    );
  }

  if (member.agent !== undefined) {
    await harness.abortTask(durableId<TaskId>(Number(member.agent)), dependencies.context);
  }

  await conversation.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, conversation.id)).runs, runId)?.members[index];

    if (stored?.state === 'running' || stored?.state === 'waiting') {
      Object.assign(stored, {
        state: 'stopped',
        error: 'It was stopped before it answered.',
        endedAt: Date.now(),
      });
    }
  }, dependencies.context);

  return readCouncil(dependencies, conversation.id);
};
