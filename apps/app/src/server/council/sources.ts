import type { Models } from '@earendil-works/pi-ai';
import { AgentDoc, type AgentState, type ConversationId } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { CouncilLineup, CouncilSlot } from '@visor/shared/council';
import type { SettingsValues } from '@visor/shared/settings';

import type { FeatureContext } from '@/server/runtime/feature-context';
import { ItemDoc, type StoredItem } from '@/server/workflow/documents';
import type { Engine } from '@/server/workflow/engine';
import { type AgentDefinition, loadAgentCatalog } from '@/server/workflow/subagents/agent-catalog';
import { childModel } from '@/server/workflow/subagents/delegation';

import { type CouncilFolders, type CouncilScope, loadCouncilCatalog } from './catalog';

const logger = getLogger(['visor', 'council']);

export type CouncilDependencies = FeatureContext & {
  engine: () => Engine;
  readSettings: () => Promise<
    Pick<SettingsValues, 'agentsRoot' | 'managedSetupFiles' | 'workflow' | 'workflows'>
  >;
  folders: CouncilFolders;
  /** Where each run of a council that makes changes saves its workers' changes. */
  patches: string;
  /** The `agents` folder in Visor's profile. */
  profileAgents: string;
  /** This instance's models, ready to read. */
  models: () => Promise<Models>;
};

// A conversation in a project reads that project's definitions from its worktree once it has one,
// else from its source checkout, as subagents do.
const scopeOf = (item: StoredItem | undefined, cwd: string | undefined): CouncilScope =>
  item?.sourceRepo
    ? { workspace: cwd ?? item.workspace ?? item.sourceRepo, sourceProject: item.sourceRepo }
    : {};

// A subagent folder with a mistake leaves councils with no subagents to name, not with no list.
const agentsOf = async (
  dependencies: CouncilDependencies,
  scope: CouncilScope,
): Promise<AgentDefinition[]> => {
  try {
    const catalog = await loadAgentCatalog(scope, {
      agentsRoot: (await dependencies.readSettings()).agentsRoot,
      profileAgents: dependencies.profileAgents,
    });

    return catalog.definitions.filter((definition) => definition.enabled);
  } catch (error) {
    logger.warning('The subagents could not be read for a council: {error}', { error });

    return [];
  }
};

/** The subagents and councils of a project, or the owner's global ones without one. */
export const projectSources = async (dependencies: CouncilDependencies, scope: CouncilScope) => {
  const agents = await agentsOf(dependencies, scope);

  const councils = await loadCouncilCatalog(
    dependencies.folders,
    scope,
    agents.map((definition) => definition.name),
  );

  return { agents, councils };
};

/** What a council of the conversation draws on: its item and agent, subagents and councils. */
export const conversationSources = async (
  dependencies: CouncilDependencies,
  id: ConversationId,
) => {
  const harness = dependencies.harness();
  const item = (await harness.snapshot(ItemDoc, id, dependencies.context))?.item ?? undefined;
  const agent = (await harness.snapshot(AgentDoc, id, dependencies.context)) ?? undefined;

  return {
    item,
    agent,
    ...(await projectSources(dependencies, scopeOf(item, agent?.cwd))),
  };
};

export type ConversationSources = Awaited<ReturnType<typeof conversationSources>>;

type ModelName = { provider: string; modelId: string; thinkingLevel?: string };

const modelPath = ({ provider, modelId, thinkingLevel }: ModelName) =>
  `${provider}/${modelId}${thinkingLevel ? `:${thinkingLevel}` : ''}`;

/**
 * The definition a slot names and the model it runs on, or what keeps it from running, in words
 * the card shows under its row.
 */
export const resolveSlot = async (
  models: Models,
  slot: CouncilSlot,
  agents: readonly AgentDefinition[],
  inherited: AgentState | undefined,
) => {
  const definition = slot.agent ? agents.find((item) => item.name === slot.agent) : undefined;

  if (slot.agent && !definition) throw new Error(`${slot.agent} isn't one of your subagents.`);

  try {
    const resolved = await childModel(
      { models },
      definition,
      inherited,
      slot.model ? modelPath(slot.model) : undefined,
    );

    return { definition, resolved };
  } catch (error) {
    const model = slot.model ?? definition?.model;

    throw new Error(
      model ? `This instance can't use ${modelPath(model)}.` : (error as Error).message,
      { cause: error },
    );
  }
};

const lineupSlots = (lineup: CouncilLineup) => [
  ...lineup.workers,
  ...lineup.reviewers,
  ...(lineup.apply ? [lineup.apply] : []),
];

export type SlotProblem = { slot: string; problem: string };

/** Why each slot of a lineup can't run as it stands. */
export const lineupProblems = async (
  models: Models,
  lineup: CouncilLineup,
  { agents, agent }: Pick<ConversationSources, 'agents' | 'agent'>,
): Promise<SlotProblem[]> =>
  (
    await Promise.all(
      lineupSlots(lineup).map(async (slot) => {
        try {
          await resolveSlot(models, slot, agents, agent);

          return [];
        } catch (error) {
          return [{ slot: slot.id, problem: (error as Error).message }];
        }
      }),
    )
  ).flat();
