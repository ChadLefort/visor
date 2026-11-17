import { createHash } from 'node:crypto';

import type { ConversationId } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { Council, EditCouncil } from '@visor/shared/council';
import type { WorkflowStage } from '@visor/shared/workflow-config';

import type { StoredItem } from '@/server/workflow/documents';

import { CouncilDoc } from './documents';
import { proposeCouncil, type ProposeOutcome } from './proposal';
import { type ConversationSources, conversationSources, type CouncilDependencies } from './sources';

const logger = getLogger(['visor', 'council']);

/** Starts a card as the owner's Start does. */
type StartCouncil = (key: string, sent: EditCouncil) => Promise<Council>;

const OUTCOMES: Record<Exclude<ProposeOutcome, 'proposed'>, string> = {
  missing: 'it isn’t one of the owner’s councils',
  busy: 'another council of this conversation is still working',
  empty: 'there is nothing for it to work on',
};

const runsLine = (name: string) =>
  `This stage runs the ${name} council. Its card is above the composer. Wait for its report, then act on it within this stage's rules. Don't call propose_council.`;

const cantRunLine = (name: string, problem: string) =>
  `The ${name} council named for this stage can't run: ${problem}. Do the stage yourself.`;

// A council that makes changes copies the worktree, so it needs one and a stage that can change files.
const changesProblem = (stage: WorkflowStage, item: StoredItem) => {
  if (stage.readOnly) return 'it makes changes, and this stage is read-only';

  return item.workspace ? undefined : 'it makes changes, and there is no worktree yet to copy';
};

// What keeps the stage's council from running here, read from its file before any card goes up.
const councilProblem = (
  stage: WorkflowStage,
  name: string,
  { councils, item }: ConversationSources & { item: StoredItem },
) => {
  const entry = councils.find((council) => council.name.toLowerCase() === name.toLowerCase());

  if (!entry) return OUTCOMES.missing;

  if (!entry.lineup) return entry.problem?.replace(/\.$/u, '') ?? OUTCOMES.missing;

  return entry.lineup.mode === 'changes' ? changesProblem(stage, item) : undefined;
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

/**
 * As work reaches a stage that names a council, puts its card up for the stage's work, and in
 * Auto starts it. Gives the line the stage's guidance adds about it.
 */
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

  const problem = councilProblem(stage, name, { ...sources, item });

  if (problem) return cantRunLine(name, problem);

  const id = proposalId(conversation, stage, item);

  const outcome = await proposeCouncil(
    dependencies,
    conversation,
    name,
    `The ${stage.name} stage of ${item.key}: ${item.summary}.`,
    sources,
    { id, stage: stage.id },
  );

  if (outcome !== 'proposed') return cantRunLine(name, OUTCOMES[outcome]);

  await startInAuto(dependencies, start, { conversation, id, item });

  return runsLine(name);
};
