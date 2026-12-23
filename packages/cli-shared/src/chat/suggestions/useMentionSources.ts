import { CouncilDefinitionSchema } from '@visor/shared/agents/council';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import {
  councilChoices,
  MentionAgentDefinitionsSchema,
  mentionConversations,
} from '@visor/shared/composer/mentions';
import type { MentionSources } from '@visor/shared/composer/mentions';
import { RemoteChatSchema } from '@visor/shared/link/link';
import { workflowChoices } from '@visor/shared/workflow/workflow-config';
import * as z from 'zod/mini';

import { useModelCatalog } from '../backend/useModelCatalog';
import { useRead } from '../backend/useRead';
import { useLinked } from '../runs/useInstances';

const CouncilsSchema = z.object({ councils: z.array(CouncilDefinitionSchema) });

const RemoteChatsSchema = z.array(RemoteChatSchema);

const WorkflowsSchema = z.object({
  settings: z.object({
    workflows: z.optional(z.array(z.object({ id: z.string(), name: z.string() }))),
  }),
});

type MentionPlace = { vm: string | undefined } & (
  { chat: string; agents: readonly StageAgentProgress[] } | { project?: string }
);

type MentionSourcesOptions = { place: MentionPlace; models: string; wanted: boolean };

export const useMentionSources = ({
  place,
  models: catalog,
  wanted,
}: MentionSourcesOptions): MentionSources => {
  const chat = 'chat' in place ? { key: place.chat } : undefined;

  const project = 'project' in place ? place.project : undefined;
  const { mentioned: instances } = useLinked(wanted, place.vm);

  const settings = useRead({ path: API_PATHS.settings, schema: WorkflowsSchema, wanted })?.settings;

  const definitions = useRead({
    path: chat
      ? apiPath('chatAgentDefinitions', chat)
      : withQuery(API_PATHS.agentDefinitions, { project }),
    schema: MentionAgentDefinitionsSchema,
    wanted,
  });

  const councils = useRead({
    path: chat ? apiPath('chatCouncils', chat) : withQuery(API_PATHS.councils, { project }),
    schema: CouncilsSchema,
    wanted,
  })?.councils;

  const remote = useRead({
    path: apiPath('remoteChats', chat ?? { key: '' }),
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
