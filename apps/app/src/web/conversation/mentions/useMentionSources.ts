import { queryOptions, useQuery } from '@tanstack/react-query';
import type { CouncilDefinition } from '@visor/shared/council';
import { type RemoteChat, RemoteChatsSchema } from '@visor/shared/link';
import {
  type CouncilChoice,
  type MentionAgentDefinition,
  type MentionConversation,
  type MentionInstance,
  mentionInstances,
  type MentionSources,
  resolveMention,
} from '@visor/shared/mentions';
import type { StageAgentProgress } from '@visor/shared/stage-agents';
import { type ModelOption, modelReference } from '@visor/shared/types';
import { type WorkflowChoice, workflowChoices } from '@visor/shared/workflow-config';
import { request } from '@visor/ui/api';

import { councilsOptions } from '@/web/council/council-api';
import { useAvailableModelCatalog } from '@/web/runs/model/queries';
import { linkOptions } from '@/web/settings/instances/link-hooks';
import { useSettings } from '@/web/settings/useSettings';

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

/**
 * The chats a conversation started on other linked instances, and how each is getting on there,
 * read again once it hands another message off.
 */
const remoteChatsOptions = (key: string | undefined, handOffs: number, enabled: boolean) =>
  queryOptions({
    queryKey: ['remote-chats', key, handOffs],
    queryFn: ({ signal }) =>
      request(`/api/tickets/${encodeURIComponent(key ?? '')}/remote-chats`, RemoteChatsSchema, {
        signal,
      }),
    enabled: enabled && Boolean(key),
    staleTime: 15_000,
  });

// Each as the @ menu offers it: with the instance's badge and its model by name where this
// instance knows it.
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

/**
 * What `@` can mention besides files: the other linked instances, the models with a login, the
 * owner's workflows and, in a conversation, its subagents, the councils it can run and the chats
 * it started on other instances.
 */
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

/** What a token after `@` mentions, if it names one of them. */
export const useMention = (token: string) => resolveMention(token, useMentionSources());
