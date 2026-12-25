import { API_PATHS } from '@visor/shared/api/api-paths';
import type { AgentChoice } from '@visor/shared/chats/conversation';
import { signedOut } from '@visor/shared/models/model-availability';
import { AgentSettingsSchema } from '@visor/shared/models/model-options';
import type { AgentSettings } from '@visor/shared/models/model-options';
import * as z from 'zod/mini';

import { useModelCatalog } from '../backend/useModelCatalog';
import { useRead } from '../backend/useRead';
import { useChat } from '../screen/store';

const DefaultsSchema = z.object({ settings: AgentSettingsSchema });

export const useStartAgent = (wanted: boolean) => {
  const chosen = useChat(({ setup }) => setup.agent);
  const changeSetup = useChat((state) => state.changeSetup);

  const { data: catalog } = useModelCatalog(API_PATHS.availableModels, wanted);

  const defaults = useRead({ path: API_PATHS.chatAgent, schema: DefaultsSchema, wanted });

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
    signedOut: signedOut(catalog),
    chosen,
    choose: (next: AgentSettings) => changeSetup((setup) => ({ ...setup, agent: next })),
  };
};
