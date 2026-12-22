import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type { AgentChoice } from '@visor/shared/chats/conversation';
import { AgentSettingsSchema } from '@visor/shared/models/model-options';
import type { AgentSettings } from '@visor/shared/models/model-options';
import * as z from 'zod/mini';

import { AVAILABLE_MODELS, useModelCatalog } from '../palette/useModelCatalog';
import { useChat } from '../screen/store';

const DefaultsSchema = z.object({ settings: AgentSettingsSchema });

export const useStartAgent = (wanted: boolean) => {
  const { chats } = useApp();
  const chosen = useChat(({ setup }) => setup.agent);
  const changeSetup = useChat((state) => state.changeSetup);

  const { data: catalog } = useModelCatalog(AVAILABLE_MODELS, wanted);

  const { data: defaults } = useQuery({
    queryKey: ['chat', 'default-agent'],
    queryFn: ({ signal }) => chats.get('/api/chat-agent', DefaultsSchema, signal),
    staleTime: 60_000,
    enabled: wanted,
  });

  const settings = chosen ?? defaults?.settings;

  const model = [...(catalog?.models ?? []), ...(catalog?.hidden ?? [])].find(
    ({ provider, id }) => provider === settings?.provider && id === settings.modelId,
  );

  const agent: AgentChoice | undefined =
    settings && model
      ? { model, thinkingLevel: settings.thinkingLevel, fast: settings.fast === true }
      : undefined;

  return {
    agent,
    settings,
    chosen,
    choose: (next: AgentSettings) => changeSetup((setup) => ({ ...setup, agent: next })),
  };
};
