import type { Capabilities } from '@visor/shared/capabilities';
import {
  ModelLoginAnswerSchema,
  ModelLoginStartSchema,
  SkillInstallSchema,
  ToolLinkInputSchema,
} from '@visor/shared/setup';
import { type Context, Hono } from 'hono';

import { anyBody, type ApiEnv, jsonBody } from '@/lib/http/middleware.server';
import type { createSetup } from '@/server/setup/setup';

// What went wrong, like a sign-in the provider refused, is the owner's to read and fix.
const attempt = async <T extends object>(c: Context<ApiEnv>, action: () => Promise<T>) => {
  try {
    return c.json(await action(), 200);
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Sign-in failed.' }, 400);
  }
};

/** Setup's tool check, skills and model sign-in, for the signed-in owner. */
export const createSetupRoutes = (setup: ReturnType<typeof createSetup>) =>
  new Hono<ApiEnv>()
    .basePath('/setup')
    .get('/tools', async (c) => c.json(await setup.tools()))
    .post('/tools/link', jsonBody(ToolLinkInputSchema, { message: 'Choose a tool.' }), (c) =>
      attempt(c, () => setup.linkTool(c.req.valid('json').tool)),
    )
    .get('/permissions', async (c) => c.json(await setup.permissions()))
    .get('/skills', async (c) => c.json(await setup.skills()))
    .post(
      '/skills/install',
      jsonBody(SkillInstallSchema, { message: 'Choose the skills to install.' }),
      (c) => attempt(c, () => setup.installSkills(c.req.valid('json').names)),
    )
    .get('/models', async (c) => c.json(await setup.models.status()))
    .post('/models/login', jsonBody(ModelLoginStartSchema), (c) => {
      const { provider, method } = c.req.valid('json');

      return attempt(c, () => setup.models.start(provider, method));
    })
    // Blank is an answer too, like github.com for Copilot's Enterprise question.
    .post('/models/answer', jsonBody(ModelLoginAnswerSchema, { message: 'Type an answer.' }), (c) =>
      attempt(c, async () => {
        setup.models.answer(c.req.valid('json').value);

        return { ok: true };
      }),
    )
    .post('/models/cancel', anyBody, (c) =>
      attempt(c, async () => {
        setup.models.cancel();

        return { ok: true };
      }),
    );

export type SetupApp = ReturnType<typeof createSetupRoutes>;

export const createCapabilityRoutes = (capabilities: () => Promise<Capabilities>) =>
  new Hono<ApiEnv>().get('/capabilities', async (c) => c.json(await capabilities()));

export type CapabilitiesApp = ReturnType<typeof createCapabilityRoutes>;
