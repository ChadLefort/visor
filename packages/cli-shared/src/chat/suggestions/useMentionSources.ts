import { skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { CouncilDefinitionSchema } from '@visor/shared/agents/council';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import {
  councilChoices,
  MentionAgentDefinitionsSchema,
  mentionConversations,
  mentionInstances,
} from '@visor/shared/composer/mentions';
import type { MentionSources } from '@visor/shared/composer/mentions';
import { LinkViewSchema, RemoteChatSchema } from '@visor/shared/link/link';
import { workflowChoices } from '@visor/shared/workflow/workflow-config';
import * as z from 'zod/mini';

import { conversationPath } from '../backend/actions';
import { useModelCatalog } from '../palette/useModelCatalog';

const CouncilsSchema = z.object({ councils: z.array(CouncilDefinitionSchema) });

const RemoteChatsSchema = z.array(RemoteChatSchema);

const WorkflowsSchema = z.object({
  settings: z.object({
    workflows: z.optional(z.array(z.object({ id: z.string(), name: z.string() }))),
  }),
});

const useSource = <T>(path: string, schema: z.core.$ZodType<T>, wanted: boolean) => {
  const { chats } = useApp();

  return useQuery({
    queryKey: ['chat', 'mentions', path],
    queryFn: wanted ? ({ signal }) => chats.get(path, schema, signal) : skipToken,
    staleTime: 60_000,
    retry: false,
  }).data;
};

type MentionPlace = { chat: string; agents: readonly StageAgentProgress[] } | { project: string };

type MentionSourcesOptions = { place: MentionPlace; models: string; wanted: boolean };

export const useMentionSources = ({
  place,
  models: catalog,
  wanted,
}: MentionSourcesOptions): MentionSources => {
  const chat = 'chat' in place ? conversationPath(place.chat) : undefined;
  const project = 'project' in place ? `?${new URLSearchParams({ project: place.project })}` : '';

  const link = useSource('/api/link', LinkViewSchema, wanted);
  const settings = useSource('/api/settings', WorkflowsSchema, wanted)?.settings;
  const definitionsPath = `${chat ?? '/api'}/agent-definitions${project}`;
  const definitions = useSource(definitionsPath, MentionAgentDefinitionsSchema, wanted);

  const councils = useSource(
    `${chat ?? '/api'}/councils${project}`,
    CouncilsSchema,
    wanted,
  )?.councils;

  const instances = link ? mentionInstances(link) : [];
  const linked = wanted && chat !== undefined && instances.length > 0;
  const remote = useSource(`${chat}/remote-chats`, RemoteChatsSchema, linked);
  const { models = [], hidden = [] } = useModelCatalog(catalog, wanted).data ?? {};

  return {
    instances,
    conversations: mentionConversations(remote ?? [], instances, models),
    models,
    hidden,
    agents: 'chat' in place ? place.agents : [],
    definitions: definitions ?? [],
    workflows: settings ? workflowChoices(settings) : [],
    councils: councilChoices(councils ?? []),
  };
};
