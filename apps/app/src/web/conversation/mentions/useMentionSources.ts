import { queryOptions, useQuery } from '@tanstack/react-query';
import {
  councilChoices,
  mentionConversations,
  mentionInstances,
  resolveMention,
} from '@visor/shared/composer/mentions';
import type { MentionSources } from '@visor/shared/composer/mentions';
import { workflowChoices } from '@visor/shared/workflow/workflow-config';
import { call } from '@visor/ui/api';

import { councilsOptions } from '~/web/council/council-api';
import { conversation as conversationRoutes, keyed } from '~/web/data/conversations';
import { useAvailableModelCatalog } from '~/web/runs/model/queries';
import { linkOptions } from '~/web/settings/instances/link-hooks';
import { useSettings } from '~/web/settings/useSettings';

import { agentDefinitionsOptions } from './agent-definitions';
import { useConversationMentions } from './conversation-mentions';

const REMOTE_CHATS_KEY = ['remote-chats'] as const;

const remoteChatsOptions = (key: string | undefined, handOffs: number, enabled: boolean) =>
  queryOptions({
    queryKey: [...REMOTE_CHATS_KEY, key, handOffs] as const,
    queryFn: ({ signal }) =>
      call(conversationRoutes['remote-chats'].$get(keyed(key ?? ''), { init: { signal } })),
    enabled: enabled && Boolean(key),
    staleTime: 15_000,
  });

type NewChatPlace = { project?: string; vm?: string };

export const useMentionSources = ({ project, vm }: NewChatPlace = {}): MentionSources => {
  const conversation = useConversationMentions();

  const instances = useQuery({
    ...linkOptions,
    select: (view) => mentionInstances(view, conversation ? conversation.vm : vm),
  }).data;

  const catalog = useAvailableModelCatalog().data;
  const models = catalog?.models;
  const definitions = useQuery(agentDefinitionsOptions(conversation?.ticketKey, project)).data;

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
    instances: instances ?? [],
    conversations: chats && mentionConversations(chats, instances ?? [], models ?? []),
    models: models ?? [],
    hidden: catalog?.hidden,
    agents: conversation?.agents,
    definitions,
    workflows: settings && workflowChoices(settings),
    councils,
  };
};

export const useMention = (token: string) => resolveMention(token, useMentionSources());
