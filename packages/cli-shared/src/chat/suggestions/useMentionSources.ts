import { CouncilDefinitionSchema } from '@visor/shared/agents/council';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import {
  councilChoices,
  MentionAgentDefinitionsSchema,
  mentionConversations,
} from '@visor/shared/composer/mentions';
import type { MentionSources } from '@visor/shared/composer/mentions';
import { RemoteChatSchema } from '@visor/shared/link/link';
import { workflowChoices } from '@visor/shared/workflow/workflow-config';
import * as z from 'zod/mini';

import { useRead } from '../backend/useRead';
import { useModelCatalog } from '../palette/useModelCatalog';
import { useLinked } from '../runs/useInstances';

const CouncilsSchema = z.object({ councils: z.array(CouncilDefinitionSchema) });

const RemoteChatsSchema = z.array(RemoteChatSchema);

const WorkflowsSchema = z.object({
  settings: z.object({
    workflows: z.optional(z.array(z.object({ id: z.string(), name: z.string() }))),
  }),
});

type MentionPlace = { chat: string; agents: readonly StageAgentProgress[] } | { project?: string };

type MentionSourcesOptions = { place: MentionPlace; models: string; wanted: boolean };

export const useMentionSources = ({
  place,
  models: catalog,
  wanted,
}: MentionSourcesOptions): MentionSources => {
  const chat = 'chat' in place ? ticketPath(place.chat) : undefined;

  const project = 'project' in place ? place.project : undefined;
  const { others: instances } = useLinked(wanted);

  const settings = useRead({ path: API_PATHS.settings, schema: WorkflowsSchema, wanted })?.settings;

  const definitions = useRead({
    path: chat ? `${chat}/agent-definitions` : withQuery(API_PATHS.agentDefinitions, { project }),
    schema: MentionAgentDefinitionsSchema,
    wanted,
  });

  const councils = useRead({
    path: chat ? `${chat}/councils` : withQuery(API_PATHS.councils, { project }),
    schema: CouncilsSchema,
    wanted,
  })?.councils;

  const remote = useRead({
    path: `${chat}/remote-chats`,
    schema: RemoteChatsSchema,
    wanted: wanted && chat !== undefined && instances.length > 0,
  });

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
