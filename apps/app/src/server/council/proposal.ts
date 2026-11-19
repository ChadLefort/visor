import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type { Conversation, ConversationId, Task, TaskId } from '@earendil-works/pi-durable';
import {
  type CouncilLineup,
  CouncilLineupSchema,
  type CouncilSlot,
  type EditCouncil,
} from '@visor/shared/council';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
import { hasStages, modelReference } from '@visor/shared/types';
import { workflowLookup } from '@visor/shared/workflow-config';
import { stageRefusal } from '@visor/shared/workflow-policy';

import { projectFolders } from '@/server/chats/projects';
import { requireProject } from '@/server/repositories/repositories';
import { startBackgroundTask } from '@/server/runtime/harness';
import { type StoredItem, WORKFLOW_ENTRY } from '@/server/workflow/documents';
import { itemWorkflow } from '@/server/workflow/item-workflow';
import { workflowContext } from '@/server/workflow/transitions';

import { publicDefinition } from './catalog';
import {
  CouncilDoc,
  isWorking,
  markStopped,
  readPublicCouncil,
  type StoredCouncilRun,
  type StoredMember,
  type StoredProposal,
  workingCouncil,
} from './documents';
import {
  type ConversationSources,
  conversationSources,
  type CouncilDependencies,
  lineupProblems,
  projectSources,
  type SlotProblem,
} from './sources';
import { removeRunWorktrees } from './worktrees';

/** What a named council came to: proposed, or why not. */
export type ProposeOutcome = 'proposed' | 'missing' | 'busy' | 'empty';

/** A card a stage puts up as it begins: its id, the same each time that stage begins, and the stage. */
export type StageProposal = { id: string; stage: string };

/**
 * What a coordinator task starts with: the run it carries out, and with `decide`, only landing
 * the pick recorded on it.
 */
export type CoordinatorInput = { run: string; decide?: boolean };

const stale = () =>
  new WorkflowControlError(
    'stale',
    'The council changed since you last looked at it. Look again, then press Start.',
  );

// A plain copy of a lineup, also of one read in a commit, whose document objects can't be cloned.
const lineupCopy = (lineup: CouncilLineup) => CouncilLineupSchema.parse(lineup);

const conversationOf = (dependencies: CouncilDependencies, key: string) =>
  dependencies.engine().conversationFor(key);

/** The conversation's councils as the owner sees them. */
const readCouncil = (dependencies: CouncilDependencies, id: ConversationId) =>
  dependencies.harness().commit((tx) => readPublicCouncil(tx, id), dependencies.context);

/**
 * The councils a new chat can start, before it exists: the owner's global ones, and the project's
 * when it starts in one.
 */
export const listProjectCouncils = async (
  dependencies: CouncilDependencies,
  project: string | undefined,
) => {
  const folder = project
    ? requireProject(
        await projectFolders(dependencies.harness(), dependencies.root(), dependencies.context),
        project,
      )
    : undefined;

  return (await projectSources(dependencies, folder ? { workspace: folder } : {})).councils.map(
    publicDefinition,
  );
};

/**
 * Every council some project can run, for a workflow stage, which isn't tied to one: the owner's
 * global councils, then each project's own, a name listed once.
 */
export const listAllCouncils = async (dependencies: CouncilDependencies) => {
  const folders = await projectFolders(
    dependencies.harness(),
    dependencies.root(),
    dependencies.context,
  );

  const lists = await Promise.all(
    [{}, ...folders.map((workspace) => ({ workspace }))].map((scope) =>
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

/** The councils the conversation can start, as the `@` menu lists them. */
export const listCouncils = async (dependencies: CouncilDependencies, key: string) => {
  const conversation = await conversationOf(dependencies, key);

  return (await conversationSources(dependencies, conversation.id)).councils.map(publicDefinition);
};

/**
 * Puts a council's lineup on the card above the composer, in place of any waiting one, for the
 * owner to change and start. Nothing runs until they press Start.
 */
export const proposeCouncil = async (
  dependencies: CouncilDependencies,
  id: ConversationId,
  name: string,
  request: string,
  read?: ConversationSources,
  stage?: StageProposal,
): Promise<ProposeOutcome> => {
  const sources = read ?? (await conversationSources(dependencies, id));

  const entry = sources.councils.find(
    (council) => council.name.toLowerCase() === name.toLowerCase(),
  );

  if (!entry?.lineup) return 'missing';

  if (!request.trim()) return 'empty';

  const problems = await lineupProblems(await dependencies.models(), entry.lineup, sources);

  const proposal: StoredProposal = {
    id: stage?.id ?? randomUUID(),
    ...(stage ? { stage: stage.stage } : {}),
    council: entry.name,
    request: request.trim(),
    lineup: entry.lineup,
    problems,
    body: entry.body,
    path: entry.path,
  };

  const conversation = await dependencies.harness().conversation(id, dependencies.context);

  if (!conversation) throw new RequestError('not-found', 'Conversation not found.');

  return conversation.commit(async (tx) => {
    const doc = await tx.doc(CouncilDoc, id);

    // A stage that begins again on a replay finds its card, or the run it started, already there.
    if (doc.proposal?.id === proposal.id || doc.runs.some((run) => run.id === proposal.id))
      return 'proposed';

    if (await workingCouncil(tx, id)) return 'busy';

    doc.proposal = structuredClone(proposal);

    return 'proposed';
  }, dependencies.context);
};

/** Saves the owner's request and lineup on the card, and what keeps any slot from running. */
export const editCouncil = async (
  dependencies: CouncilDependencies,
  key: string,
  input: EditCouncil,
) => {
  const conversation = await conversationOf(dependencies, key);
  const sources = await conversationSources(dependencies, conversation.id);
  const problems = await lineupProblems(await dependencies.models(), input.lineup, sources);

  await conversation.commit(async (tx) => {
    const { proposal } = await tx.doc(CouncilDoc, conversation.id);

    if (proposal?.id !== input.id) throw stale();

    proposal.request = input.request;
    proposal.lineup = lineupCopy(input.lineup);
    proposal.problems = problems;
  }, dependencies.context);

  return readCouncil(dependencies, conversation.id);
};

// A stage's card held the stage, so the agent hears it's gone and does the stage itself.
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

/**
 * Drops the card the owner dismissed; one dismissed already is gone. A card a stage put up tells
 * the agent, which a mention's doesn't need.
 */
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

const membersOf = (slots: readonly CouncilSlot[], role: StoredMember['role']): StoredMember[] =>
  slots
    .flatMap((slot) => Array.from({ length: slot.count }, () => slot))
    .map((slot, index) => ({
      role,
      number: index + 1,
      slot: slot.id,
      state: 'waiting',
      ...(slot.agent ? { agentName: slot.agent } : {}),
      ...(slot.model ? { model: modelReference(slot.model.provider, slot.model.modelId) } : {}),
      ...(slot.model?.thinkingLevel ? { thinking: slot.model.thinkingLevel } : {}),
    }));

// Workers of a council that makes changes copy the conversation's worktree, and save their
// changes under the profile.
const changesOf = (
  dependencies: CouncilDependencies,
  proposal: StoredProposal,
  workspace: string | undefined,
) =>
  proposal.lineup.mode === 'changes' && workspace
    ? { primary: workspace, patches: join(dependencies.patches, proposal.id) }
    : {};

const runOf = (proposal: StoredProposal, now: number): StoredCouncilRun => ({
  id: proposal.id,
  council: proposal.council,
  request: proposal.request,
  mode: proposal.lineup.mode,
  phase: 'workers',
  members: [
    ...membersOf(proposal.lineup.workers, 'worker'),
    ...membersOf(proposal.lineup.reviewers, 'reviewer'),
  ],
  reviews: [],
  startedAt: now,
  body: proposal.body,
  path: proposal.path,
  lineup: lineupCopy(proposal.lineup),
});

// A council that makes changes copies the worktree, and only where the stage lets work change files.
const changesRefusal = async (dependencies: CouncilDependencies, item: StoredItem | undefined) => {
  if (!item?.workspace) return 'Prepare the worktree first, so the workers have something to copy.';

  if (!hasStages(item)) return undefined;

  const workflow = itemWorkflow(workflowLookup(await dependencies.readSettings()), item);

  return stageRefusal(item, 'mutate', workflow)
    ? 'A council that makes changes needs a stage that can change files, like Implement.'
    : undefined;
};

// Start starts what the owner saw, and only a lineup that can run.
const refuseStart = (
  proposal: StoredProposal,
  sent: EditCouncil,
  problems: readonly SlotProblem[],
  refusal: string | undefined,
) => {
  if (proposal.id !== sent.id || proposal.request !== sent.request) throw stale();

  if (!isDeepStrictEqual(lineupCopy(proposal.lineup), lineupCopy(sent.lineup))) throw stale();

  // Checked again now, as a model or subagent can go after the last edit.
  const [problem] = [...proposal.problems, ...problems];

  if (problem)
    throw new WorkflowControlError('invalid-request', `Fix the card first: ${problem.problem}`);

  if (sent.lineup.mode === 'changes' && refusal)
    throw new WorkflowControlError('invalid-request', refusal);
};

/**
 * Starts the council the owner looked at: records its run, drops the card and starts its
 * coordinator, all in one commit. A second press finds the run already started and starts nothing.
 */
export const startCouncil = async <S extends { phase: string }, R, H extends object>(
  dependencies: CouncilDependencies,
  coordinator: Task<CoordinatorInput, S, R, H>,
  key: string,
  sent: EditCouncil,
) => {
  const conversation = await conversationOf(dependencies, key);
  const sources = await conversationSources(dependencies, conversation.id);
  const problems = await lineupProblems(await dependencies.models(), sent.lineup, sources);
  const refusal = await changesRefusal(dependencies, sources.item);

  await conversation.commit(async (tx) => {
    const doc = await tx.doc(CouncilDoc, conversation.id);

    if (!doc.proposal && doc.runs.some((run) => run.id === sent.id)) return;

    if (!doc.proposal) throw stale();

    refuseStart(doc.proposal, sent, problems, refusal);

    const working = await workingCouncil(tx, conversation.id);

    if (working)
      throw new WorkflowControlError(
        'invalid-request',
        `The ${working.council} council is still working. Start this one once it finishes.`,
      );

    const run = {
      ...runOf(doc.proposal, Date.now()),
      ...changesOf(dependencies, doc.proposal, sources.item?.workspace),
    };

    run.coordinator = String(await startBackgroundTask(tx, coordinator, { run: run.id }));
    doc.runs.push(run);
    delete doc.proposal;
  }, dependencies.context);

  return readCouncil(dependencies, conversation.id);
};

/** Stops a council that works: its coordinator, which stops every member it started. */
export const stopCouncil = async (
  dependencies: CouncilDependencies,
  key: string,
  runId: string,
) => {
  const conversation = await conversationOf(dependencies, key);
  const harness = dependencies.harness();
  const doc = await harness.snapshot(CouncilDoc, conversation.id, dependencies.context);
  const run = doc?.runs.find((each) => each.id === runId);

  if (!run)
    throw new WorkflowControlError(
      'invalid-request',
      'That council run is not part of this conversation.',
    );

  if (run.coordinator && (isWorking(run) || run.phase === 'decide'))
    await harness.abortTask(Number(run.coordinator) as TaskId, dependencies.context);

  await conversation.commit(async (tx) => {
    const stored = (await tx.doc(CouncilDoc, conversation.id)).runs.find(
      (each) => each.id === runId,
    );

    if (stored && (isWorking(stored) || stored.phase === 'decide')) markStopped(stored, Date.now());
  }, dependencies.context);

  // A run waiting on the owner's pick has no task left to clean up after it.
  await removeRunWorktrees(run);

  return readCouncil(dependencies, conversation.id);
};
