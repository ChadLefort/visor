import { queryOptions, useQuery } from '@tanstack/react-query';
import type { CouncilDefinition } from '@visor/shared/agents/council';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { mentionInstances, resolveMention } from '@visor/shared/composer/mentions';
import type {
  CouncilChoice,
  MentionAgentDefinition,
  MentionConversation,
  MentionInstance,
  MentionSources,
} from '@visor/shared/composer/mentions';
import type { RemoteChat } from '@visor/shared/link/link';
import { modelReference } from '@visor/shared/types';
import type { ModelOption } from '@visor/shared/types';
import { workflowChoices } from '@visor/shared/workflow/workflow-config';
import type { WorkflowChoice } from '@visor/shared/workflow/workflow-config';
import { call } from '@visor/ui/api';

import { councilsOptions } from '~/web/council/council-api';
import { conversation as conversationRoutes, keyed } from '~/web/data/conversations';
import { useAvailableModelCatalog } from '~/web/runs/model/queries';
import { linkOptions } from '~/web/settings/instances/link-hooks';
import { useSettings } from '~/web/settings/useSettings';

import { agentDefinitionsOptions } from './agent-definitions';
import { useConversationMentions } from './conversation-mentions';

const NO_INSTANCES: readonly MentionInstance[] = [];
const NO_MODELS: readonly ModelOption[] = [];
const NO_DEFINITIONS: readonly MentionAgentDefinition[] = [];
const NO_AGENTS: readonly StageAgentProgress[] = [];
const NO_CONVERSATIONS: readonly MentionConversation[] = [];
const NO_WORKFLOWS: readonly WorkflowChoice[] = [];
const NO_COUNCILS: readonly CouncilChoice[] = [];

const councilChoices = (councils: readonly CouncilDefinition[]): CouncilChoice[] =>
  councils.map(({ name, description, problem }) => ({
    name,
    ...(description ? { description } : {}),
    ...(problem ? { problem } : {}),
  }));

export const remoteChatsKey = (key: string | undefined, handOffs: number) =>
  ['remote-chats', key, handOffs] as const;

const remoteChatsOptions = (key: string | undefined, handOffs: number, enabled: boolean) =>
  queryOptions({
    queryKey: remoteChatsKey(key, handOffs),
    queryFn: ({ signal }) =>
      call(conversationRoutes['remote-chats'].$get(keyed(key ?? ''), { init: { signal } })),
    enabled: enabled && Boolean(key),
    staleTime: 15_000,
  });

const mentionConversations = (
  chats: readonly RemoteChat[],
  instances: readonly MentionInstance[],
  models: readonly ModelOption[],
): MentionConversation[] =>
  chats.map(({ instance, key, summary, number, state }) => {
    const model = models.find((item) => modelReference(item.provider, item.id) === state?.model);

    return {
      instance: instances.find((item) => item.url === instance.url) ?? instance,
      key,
      summary,
      number,
      ...(state?.model ? { model: model?.name ?? state.model } : {}),
      ...(state ? { status: state.status === 'running' ? 'running' : 'done' } : {}),
      ...(state?.archived ? { archived: true } : {}),
    };
  });

export const useMentionSources = (project?: string): MentionSources => {
  const instances = useQuery({ ...linkOptions, select: mentionInstances, staleTime: 60_000 }).data;
  const catalog = useAvailableModelCatalog().data;
  const models = catalog?.models;
  const conversation = useConversationMentions();
  const definitions = useQuery(agentDefinitionsOptions(conversation?.ticketKey, project)).data;
  const agents = conversation?.agents;

  const councils = useQuery({
    ...councilsOptions(conversation?.ticketKey, project),
    select: councilChoices,
  }).data;

  const settings = useSettings().data?.settings;

  const chats = useQuery(
    remoteChatsOptions(
      conversation?.ticketKey,
      conversation?.handOffs.length ?? 0,
      Boolean(instances?.length),
    ),
  ).data;

  return {
    instances: instances ?? NO_INSTANCES,
    conversations: chats
      ? mentionConversations(chats, instances ?? NO_INSTANCES, models ?? NO_MODELS)
      : NO_CONVERSATIONS,
    models: models ?? NO_MODELS,
    hidden: catalog?.hidden ?? NO_MODELS,
    agents: agents ?? NO_AGENTS,
    definitions: definitions ?? NO_DEFINITIONS,
    workflows: settings ? workflowChoices(settings) : NO_WORKFLOWS,
    councils: councils ?? NO_COUNCILS,
  };
};

export const useMention = (token: string) => resolveMention(token, useMentionSources());
