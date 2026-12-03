import type { Models } from '@earendil-works/pi-ai';
import { AgentDoc } from '@earendil-works/pi-durable';
import type { AgentState, ConversationId } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { CouncilLineup, CouncilSlot } from '@visor/shared/agents/council';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { modelReference } from '@visor/shared/types';

import type { FeatureContext } from '~/server/runtime/feature-context';
import { definitionScope } from '~/server/workflow/definition-catalog';
import type { DefinitionScope } from '~/server/workflow/definition-catalog';
import { ItemDoc } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';
import { loadAgentCatalog } from '~/server/workflow/subagents/agent-catalog';
import type { AgentDefinition } from '~/server/workflow/subagents/agent-catalog';
import { childModel } from '~/server/workflow/subagents/delegation';

import { loadCouncilCatalog } from './catalog';
import type { CouncilDirectories } from './catalog';

const logger = getLogger(['visor', 'council']);

export type CouncilDependencies = FeatureContext & {
  engine: () => Engine;
  readSettings: () => Promise<
    Pick<SettingsValues, 'agentsRoot' | 'managedSetupFiles' | 'workflow' | 'workflows'>
  >;
  folders: CouncilDirectories;
  patches: string;
  pushPasses: string;
  profileAgents: string;
  models: () => Promise<Models>;
  install?: ((worktree: string, signal?: AbortSignal) => Promise<boolean>) | undefined;
};

// oxlint-disable-next-line visor/comments
// A subagent directory with a mistake leaves councils with no subagents to name, not with no list.
const agentsOf = async (
  dependencies: CouncilDependencies,
  scope: DefinitionScope,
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

export const projectSources = async (dependencies: CouncilDependencies, scope: DefinitionScope) => {
  const agents = await agentsOf(dependencies, scope);

  const councils = await loadCouncilCatalog(
    dependencies.folders,
    scope,
    agents.map((definition) => definition.name),
  );

  return { agents, councils };
};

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
    ...(await projectSources(dependencies, definitionScope(item, agent?.cwd))),
  };
};

export type ConversationSources = Awaited<ReturnType<typeof conversationSources>>;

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
      slot.model
        ? modelReference(slot.model.provider, slot.model.modelId, slot.model.thinkingLevel)
        : undefined,
    );

    return { definition, resolved };
  } catch (error) {
    const model = slot.model ?? definition?.model;

    throw new Error(
      model
        ? `This instance can't use ${modelReference(model.provider, model.modelId, slot.model?.thinkingLevel)}.`
        : error instanceof Error
          ? error.message
          : String(error),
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
          return [
            { slot: slot.id, problem: error instanceof Error ? error.message : String(error) },
          ];
        }
      }),
    )
  ).flat();
