import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import type { ConversationId, Task, TaskId } from '@earendil-works/pi-durable';
import {
  type CouncilLineup,
  CouncilLineupSchema,
  type CouncilSlot,
  type EditCouncil,
} from '@visor/shared/council';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';

import { projectFolders } from '@/server/chats/projects';
import { requireProject } from '@/server/repositories/repositories';
import { startBackgroundTask } from '@/server/runtime/harness';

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

/** What a named council came to: proposed, or why not. */
export type ProposeOutcome = 'proposed' | 'missing' | 'busy' | 'empty';

/** What a coordinator task starts with: the run it carries out. */
export type CoordinatorInput = { run: string };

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
): Promise<ProposeOutcome> => {
  const sources = read ?? (await conversationSources(dependencies, id));

  const entry = sources.councils.find(
    (council) => council.name.toLowerCase() === name.toLowerCase(),
  );

  if (!entry?.lineup) return 'missing';

  if (!request.trim()) return 'empty';

  const problems = await lineupProblems(await dependencies.models(), entry.lineup, sources);

  const proposal: StoredProposal = {
    id: randomUUID(),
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

/** Drops the card the owner dismissed; one dismissed already is gone. */
export const dismissCouncil = async (
  dependencies: CouncilDependencies,
  key: string,
  id: string,
) => {
  const conversation = await conversationOf(dependencies, key);

  await conversation.commit(async (tx) => {
    const doc = await tx.doc(CouncilDoc, conversation.id);

    if (doc.proposal && doc.proposal.id !== id) throw stale();

    delete doc.proposal;
  }, dependencies.context);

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
      ...(slot.model ? { model: `${slot.model.provider}/${slot.model.modelId}` } : {}),
      ...(slot.model?.thinkingLevel ? { thinking: slot.model.thinkingLevel } : {}),
    }));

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

// Start starts what the owner saw, and only a lineup that can run.
const refuseStart = (
  proposal: StoredProposal,
  sent: EditCouncil,
  problems: readonly SlotProblem[],
) => {
  if (proposal.id !== sent.id || proposal.request !== sent.request) throw stale();

  if (!isDeepStrictEqual(lineupCopy(proposal.lineup), lineupCopy(sent.lineup))) throw stale();

  // Checked again now, as a model or subagent can go after the last edit.
  const [problem] = [...proposal.problems, ...problems];

  if (problem)
    throw new WorkflowControlError('invalid-request', `Fix the card first: ${problem.problem}`);

  if (sent.lineup.mode === 'changes')
    throw new WorkflowControlError(
      'invalid-request',
      "Councils that make changes aren't ready yet.",
    );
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

  await conversation.commit(async (tx) => {
    const doc = await tx.doc(CouncilDoc, conversation.id);

    if (!doc.proposal && doc.runs.some((run) => run.id === sent.id)) return;

    if (!doc.proposal) throw stale();

    refuseStart(doc.proposal, sent, problems);

    const working = await workingCouncil(tx, conversation.id);

    if (working)
      throw new WorkflowControlError(
        'invalid-request',
        `The ${working.council} council is still working. Start this one once it finishes.`,
      );

    const run = runOf(doc.proposal, Date.now());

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

  if (isWorking(run) && run.coordinator)
    await harness.abortTask(Number(run.coordinator) as TaskId, dependencies.context);

  await conversation.commit(async (tx) => {
    const stored = (await tx.doc(CouncilDoc, conversation.id)).runs.find(
      (each) => each.id === runId,
    );

    if (stored && isWorking(stored)) markStopped(stored, Date.now());
  }, dependencies.context);

  return readCouncil(dependencies, conversation.id);
};
