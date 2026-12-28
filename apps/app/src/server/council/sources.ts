import type { Models } from '@earendil-works/pi-ai';
import { AgentDoc } from '@earendil-works/pi-durable';
import type { ConversationId } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { ROLE_NAMES } from '@visor/shared/agents/council';
import type { CouncilLineup, CouncilSlot, SlotNote } from '@visor/shared/agents/council';
import { MEMBER_ROLES } from '@visor/shared/agents/council-lineup';
import { modelReference } from '@visor/shared/models/model-options';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { leftOutOfVm, REPLACED_BY, runsInVm } from '@visor/shared/vms/vm-models';

import type { FeatureContext } from '~/server/runtime/feature-context';
import { replacedInVm } from '~/server/vm-models/replaced';
import type { listVms } from '~/server/vms/vm-cli';
import { definitionScope } from '~/server/workflow/definition-catalog';
import type { DefinitionScope } from '~/server/workflow/definition-catalog';
import { ItemDoc } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';
import { loadAgentCatalog } from '~/server/workflow/subagents/agent-catalog';
import type { AgentDefinition, ResolvedModel } from '~/server/workflow/subagents/agent-catalog';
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
  vms: typeof listVms;
  profileAgents: string;
  models: () => Promise<Models>;
  inVm: boolean;
  install?: ((worktree: string, signal?: AbortSignal) => Promise<boolean>) | undefined;
};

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
    inVm: dependencies.inVm,
    ...(await projectSources(dependencies, definitionScope(item, agent?.cwd))),
  };
};

export type ConversationSources = Awaited<ReturnType<typeof conversationSources>>;

type SlotSources = Pick<ConversationSources, 'agents' | 'agent' | 'inVm'>;

export const resolveSlot = async (
  models: Models,
  slot: CouncilSlot,
  { agents, agent: inherited, inVm }: SlotSources,
) => {
  const definition = slot.agent ? agents.find((item) => item.name === slot.agent) : undefined;

  if (slot.agent && !definition) throw new Error(`${slot.agent} isn't one of your subagents.`);

  try {
    const thinkingLevel =
      slot.model?.thinkingLevel ?? definition?.thinking ?? inherited?.thinkingLevel ?? 'medium';

    const replaced = await replacedInVm(
      { models, inVm },
      { model: slot.model, thinkingLevel },
      inherited?.model,
    );

    const resolved =
      replaced ??
      (await childModel(
        { models, inVm },
        definition,
        inherited,
        slot.model
          ? modelReference(slot.model.provider, slot.model.modelId, slot.model.thinkingLevel)
          : undefined,
      ));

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

export const lineupSlots = (lineup: CouncilLineup) => [
  ...lineup.workers,
  ...lineup.reviewers,
  ...(lineup.apply ? [lineup.apply] : []),
];

export type SlotProblem = { slot: string; problem: string };

const savedModel = (slot: CouncilSlot, agents: readonly AgentDefinition[]) =>
  slot.model ?? agents.find(({ name }) => name === slot.agent)?.model;

export const replacedNotes = (slot: string, resolved: ResolvedModel | undefined): SlotNote[] =>
  resolved?.replaced ? [{ slot, note: REPLACED_BY[resolved.replaced] }] : [];

type SlotCheck = {
  slot: CouncilSlot;
  problem?: string;
  resolved?: ResolvedModel | undefined;
  unmatched: boolean;
};

const checkSlot = async (
  models: Models,
  slot: CouncilSlot,
  sources: SlotSources,
): Promise<SlotCheck> => {
  const wanted = savedModel(slot, sources.agents);
  const refused = sources.inVm && wanted !== undefined && !runsInVm(wanted);

  try {
    const { resolved } = await resolveSlot(models, slot, sources);

    return { slot, resolved, unmatched: refused && resolved?.replaced !== 'same' };
  } catch (error) {
    return {
      slot,
      problem: error instanceof Error ? error.message : String(error),
      unmatched: refused,
    };
  }
};

const summed = (checks: readonly SlotCheck[]) => ({
  problems: checks.flatMap(({ slot: { id: slot }, problem }): SlotProblem[] =>
    problem ? [{ slot, problem }] : [],
  ),
  notes: checks.flatMap(({ slot, resolved }) => replacedNotes(slot.id, resolved)),
  replaced: new Map(
    checks.flatMap(({ slot, resolved }) =>
      resolved?.replaced ? [[slot.id, resolved] as const] : [],
    ),
  ),
});

export const checkLineup = async (models: Models, lineup: CouncilLineup, sources: SlotSources) =>
  summed(await Promise.all(lineupSlots(lineup).map((slot) => checkSlot(models, slot, sources))));

export const lineupHere = async (models: Models, lineup: CouncilLineup, sources: SlotSources) => {
  const leftOut: SlotNote[] = [];
  const checked: SlotCheck[] = [];
  const kept = { ...lineup };

  for (const part of ['workers', 'reviewers'] as const) {
    const checks = await Promise.all(lineup[part].map((slot) => checkSlot(models, slot, sources)));

    const stays =
      checks.find(({ unmatched, problem }) => !unmatched && !problem) ??
      checks.find(({ problem }) => !problem);

    const left = checks.filter((check) => stays && check !== stays && check.unmatched);
    const staying = checks.filter((check) => !left.includes(check));

    checked.push(...staying);
    kept[part] = staying.map(({ slot }) => slot);

    for (const { slot } of left) {
      const model = savedModel(slot, sources.agents);

      if (model) leftOut.push({ note: leftOutOfVm(ROLE_NAMES[MEMBER_ROLES[part]], model.modelId) });
    }
  }

  if (lineup.apply) checked.push(await checkSlot(models, lineup.apply, sources));

  const { problems, notes } = summed(checked);

  return { lineup: kept, problems, notes: [...leftOut, ...notes] };
};
