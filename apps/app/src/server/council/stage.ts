import { createHash } from 'node:crypto';

import type { ConversationId } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { Council, CouncilOutcome, EditCouncil } from '@visor/shared/agents/council';
import { hasStages, runsOffHost } from '@visor/shared/chats/ticket';
import { findStage, workflowLookup } from '@visor/shared/workflow/workflow-config';
import type { WorkflowStage } from '@visor/shared/workflow/workflow-config';

import { ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { itemWorkflow } from '~/server/workflow/item-workflow';

import type { CouncilEntry } from './catalog';
import { CouncilDoc } from './documents';
import { proposeCouncil } from './proposal';
import { conversationSources } from './sources';
import type { ConversationSources, CouncilDependencies } from './sources';

const logger = getLogger(['visor', 'council']);

type StartCouncil = (key: string, sent: EditCouncil) => Promise<Council>;

const OUTCOMES: Record<Exclude<CouncilOutcome, 'proposed'>, string> = {
  missing: 'it isn’t one of the owner’s councils',
  busy: 'another council of this conversation is still working',
  empty: 'there is nothing for it to work on',
};

const runsLine = (name: string) =>
  `This stage runs the ${name} council. Its card is above the composer. Wait for its report, then act on it within this stage's rules. Don't propose or start a council with the council tool.`;

const cantRunLine = (name: string, problem: string) =>
  `The ${name} council named for this stage can't run: ${problem}. Do the stage yourself.`;

const worktreeFirstLine = (name: string) =>
  `This stage runs the ${name} council, whose workers each copy your worktree. Call \`prepare_workspace\` now and leave the change to them: its result puts the council's card up.`;

const namedCouncil = (councils: ConversationSources['councils'], name: string) =>
  councils.find((council) => council.name.toLowerCase() === name.toLowerCase());

// What keeps the stage's council from running here, read from its file before any card goes up.
const councilProblem = (
  stage: WorkflowStage,
  item: StoredItem,
  entry: CouncilEntry | undefined,
) => {
  if (!entry) return OUTCOMES.missing;

  if (!entry.lineup) return entry.problem?.replace(/\.$/u, '') ?? OUTCOMES.missing;

  if (entry.lineup.mode !== 'changes') return undefined;

  if (stage.readOnly) return 'it makes changes, and this stage is read-only';

  if (runsOffHost(item.workspaceRuntime)) {
    return "it makes changes, and its workers would run on the owner's computer instead of in this work's VM";
  }

  return item.workspace || (item.sourceRepo && !item.plainFolder && !item.sandboxed)
    ? undefined
    : 'it makes changes, and this work can have no worktree to make them in';
};

// The same each time this stage begins at this point of the work, so a replay finds its own card.
const proposalId = (conversation: ConversationId, stage: WorkflowStage, item: StoredItem) =>
  `stage-${createHash('sha256')
    .update(
      `${conversation}:${stage.id}:${stage.council}:${item.results.at(-1)?.recordedAt ?? item.createdAt}`,
    )
    .digest('hex')
    .slice(0, 32)}`;

// In Auto the card starts by itself, as the owner's Start would, unless something on it can't run.
const startInAuto = async (
  dependencies: CouncilDependencies,
  start: StartCouncil,
  { conversation, id, item }: { conversation: ConversationId; id: string; item: StoredItem },
) => {
  if (item.mode === 'manual') return;

  const doc = await dependencies.harness().snapshot(CouncilDoc, conversation, dependencies.context);
  const proposal = doc?.proposal;

  if (proposal?.id !== id || proposal.problems.length) return;

  try {
    await start(item.key, { id: proposal.id, request: proposal.request, lineup: proposal.lineup });
  } catch (error) {
    logger.warning("A stage's council waits for the owner: {error}", { error });
  }
};

const noteAwaited = async (
  { harness, context }: CouncilDependencies,
  id: ConversationId,
  stage?: string,
) =>
  harness().commit(async (tx) => {
    const { item } = await tx.doc(ItemDoc, id);

    if (item && stage) item.councilAwaitsWorktree = stage;
    else if (item) delete item.councilAwaitsWorktree;
  }, context);

export const beginStageCouncil = async (
  dependencies: CouncilDependencies,
  start: StartCouncil,
  conversation: ConversationId,
  stage: WorkflowStage | undefined,
) => {
  const name = stage?.council;

  if (!stage || !name) return undefined;

  const sources = await conversationSources(dependencies, conversation);
  const { item } = sources;

  if (!item) return undefined;

  const cantRun = async (reason: string) => {
    if (item.councilAwaitsWorktree) await noteAwaited(dependencies, conversation);

    return cantRunLine(name, reason);
  };

  const entry = namedCouncil(sources.councils, name);
  const problem = councilProblem(stage, item, entry);

  if (problem) return cantRun(problem);

  if (entry?.lineup?.mode === 'changes' && !item.workspace) {
    await noteAwaited(dependencies, conversation, stage.id);

    return worktreeFirstLine(name);
  }

  const id = proposalId(conversation, stage, item);

  const outcome = await proposeCouncil(
    dependencies,
    conversation,
    name,
    `The ${stage.name} stage of ${item.key}: ${item.summary}.`,
    sources,
    { id, stage: stage.id },
  );

  if (outcome !== 'proposed') return cantRun(OUTCOMES[outcome]);

  await startInAuto(dependencies, start, { conversation, id, item });

  return runsLine(name);
};

export const beginWorktreeCouncil = async (
  dependencies: CouncilDependencies,
  start: StartCouncil,
  conversation: ConversationId,
) => {
  const item = (await dependencies.harness().snapshot(ItemDoc, conversation, dependencies.context))
    ?.item;

  if (!item || !hasStages(item) || item.councilAwaitsWorktree !== item.stage) return undefined;

  const workflow = itemWorkflow(workflowLookup(await dependencies.readSettings()), item);

  return beginStageCouncil(dependencies, start, conversation, findStage(workflow, item.stage));
};
