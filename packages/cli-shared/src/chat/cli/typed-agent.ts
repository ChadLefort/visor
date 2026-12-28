import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { ModelCatalogSchema } from '@visor/shared/chats/conversation';
import type { ConversationSnapshot, ModelCatalog } from '@visor/shared/chats/conversation';
import {
  AgentSettingsSchema,
  modelReference,
  ThinkingLevelSchema,
} from '@visor/shared/models/model-options';
import type { AgentSettings, ThinkingLevel } from '@visor/shared/models/model-options';
import { findModel } from '@visor/shared/models/model-search';
import { settingsForModel } from '@visor/shared/models/model-settings';
import * as z from 'zod/mini';

import type { ChatBackend } from '../backend/client';

export type TypedAgent = { model?: string; thinking?: ThinkingLevel };

const DefaultsSchema = z.object({ settings: AgentSettingsSchema });

const usable = ({ models, hidden = [], runnable }: ModelCatalog) =>
  [...models, ...hidden].filter(
    ({ provider, id }) => !runnable || runnable.includes(modelReference(provider, id)),
  );

type NamedModel = { name: string; level?: ThinkingLevel };

const splitLevel = (typed: string): NamedModel => {
  const colon = typed.lastIndexOf(':');
  const level = ThinkingLevelSchema.safeParse(typed.slice(colon + 1)).data;

  return colon > 0 && level ? { name: typed.slice(0, colon), level } : { name: typed };
};

const currentSettings = async (
  backend: ChatBackend,
  chat?: ConversationSnapshot,
): Promise<AgentSettings> => {
  if (!chat) return (await backend.get(API_PATHS.chatAgent, DefaultsSchema)).settings;

  const { model, thinkingLevel, fast } = chat.agent;

  return { provider: model.provider, modelId: model.id, thinkingLevel, fast };
};

export const typedAgent = async (
  backend: ChatBackend,
  { model: typed, thinking }: TypedAgent,
  chat?: ConversationSnapshot,
): Promise<AgentSettings | undefined> => {
  if (typed === undefined && !thinking) return undefined;

  const [catalog, current] = await Promise.all([
    backend.get(
      chat ? apiPath('chatModels', { key: chat.ticket.key }) : API_PATHS.availableModels,
      ModelCatalogSchema,
    ),
    currentSettings(backend, chat),
  ]);

  const { name, level }: NamedModel =
    typed === undefined
      ? { name: modelReference(current.provider, current.modelId) }
      : splitLevel(typed.trim());

  const models = usable(catalog);

  const model =
    models.find(
      ({ provider, id }) => modelReference(provider, id).toLowerCase() === name.toLowerCase(),
    ) ?? findModel(models, name);

  if (!model) throw new Error(`No model you can use here matches "${name}".`);

  const wanted = thinking ?? level;

  if (wanted && !model.thinkingLevels.includes(wanted)) {
    throw new Error(
      `${model.name} can't think at "${wanted}". Pick ${model.thinkingLevels.join(', ')}.`,
    );
  }

  return typed === undefined
    ? { ...current, thinkingLevel: wanted ?? current.thinkingLevel }
    : settingsForModel(model, wanted ?? current.thinkingLevel);
};
