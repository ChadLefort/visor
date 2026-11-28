import { ModelRetrySchema } from '@visor/shared/models/model-availability';
import { CopilotUsageChoiceSchema } from '@visor/shared/models/provider-usage';
import { Hono } from 'hono';
import * as z from 'zod';

import { type ApiEnv, jsonBody, parsedBody, queryOf } from '~/lib/http/middleware.server';

import type { createModelReads } from './runtime';
import { parseFavoriteInput, parseProviderModelsInput } from './settings/model-preferences';

const ok = { ok: true } as const;

/** The models Settings lists, favorites and chooses for the pickers, the chat agent's, what's been used, and what runs. */
export const createModelRoutes = (models: ReturnType<typeof createModelReads>) =>
  new Hono<ApiEnv>()
    .get('/models', async (c) => c.json(await models.modelsForSettings()))
    .get('/models/available', async (c) => c.json(await models.availableModels()))
    .get('/chat-agent', async (c) =>
      c.json(await models.chatAgent(c.req.query('provider'), c.req.query('model'))),
    )
    .post('/model-favorites', parsedBody(parseFavoriteInput), async (c) =>
      c.json(await models.setSettingsModelFavorite(c.req.valid('json'))),
    )
    .get('/model-visibility', async (c) => c.json(await models.modelVisibility()))
    .post('/model-visibility', parsedBody(parseProviderModelsInput), async (c) =>
      c.json(await models.setProviderModels(c.req.valid('json'))),
    )
    .post('/models/retry', jsonBody(ModelRetrySchema), async (c) => {
      await models.retryModel(c.req.valid('json'));

      return c.json(ok);
    })
    .get('/usage', async (c) => c.json(await models.usage()))
    .post('/usage/refresh', async (c) => c.json(await models.refreshUsage()))
    .get('/usage/copilot', async (c) => c.json(await models.copilotUsageSources(c.req.raw.signal)))
    .put('/usage/copilot', jsonBody(CopilotUsageChoiceSchema), async (c) => {
      await models.setCopilotUsage(c.req.valid('json').organization);

      return c.json(ok);
    });

export type ModelsApp = ReturnType<typeof createModelRoutes>;

export const createAgentDefinitionRoutes = (models: ReturnType<typeof createModelReads>) =>
  new Hono<ApiEnv>().get(
    '/agent-definitions',
    queryOf(z.object({ project: z.string().max(4096).optional() })),
    async (c) => c.json(await models.agentDefinitions(undefined, c.req.valid('query').project)),
  );
