import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { ModelCatalogSchema } from '@visor/shared/chats/conversation';
import type { AgentChoice } from '@visor/shared/chats/conversation';
import { AgentSettingsSchema } from '@visor/shared/models/model-options';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { useState } from 'react';
import * as z from 'zod/mini';

export const START_MODELS = '/api/models/available';

const DefaultsSchema = z.object({ settings: AgentSettingsSchema });

export const useStartAgent = () => {
  const { chats } = useApp();
  const [chosen, setChosen] = useState<AgentSettings>();

  const { data: catalog } = useQuery({
    queryKey: ['chat', 'models', START_MODELS],
    queryFn: ({ signal }) => chats.get(START_MODELS, ModelCatalogSchema, signal),
    staleTime: 60_000,
  });

  const { data: defaults } = useQuery({
    queryKey: ['chat', 'default-agent'],
    queryFn: ({ signal }) => chats.get('/api/chat-agent', DefaultsSchema, signal),
    staleTime: 60_000,
  });

  const settings = chosen ?? defaults?.settings;

  const model = [...(catalog?.models ?? []), ...(catalog?.hidden ?? [])].find(
    ({ provider, id }) => provider === settings?.provider && id === settings.modelId,
  );

  const agent: AgentChoice | undefined =
    settings && model
      ? { model, thinkingLevel: settings.thinkingLevel, fast: settings.fast === true }
      : undefined;

  return { agent, settings, chosen, choose: setChosen };
};
