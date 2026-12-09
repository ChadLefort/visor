import { parseRequest } from '@visor/shared/responses';
import {
  ModelLoginAnswerSchema,
  ModelLoginLogoutSchema,
  ModelLoginStartSchema,
  SkillInstallSchema,
  ToolLinkInputSchema,
} from '@visor/shared/setup/setup';
import { SkillSlashOnlySchema } from '@visor/shared/tools/capabilities';
import type { Capabilities } from '@visor/shared/tools/capabilities';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { anyBody, jsonBody, parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { createSetup } from '~/server/setup/setup';

// What went wrong, like a sign-in the provider refused, is the owner's to read and fix.
const attempt = async <T extends object>(c: Context<ApiEnv>, action: () => Promise<T>) => {
  try {
    return c.json(await action(), 200);
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Sign-in failed.' }, 400);
  }
};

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
      (c) => {
        const { names, force } = c.req.valid('json');

        return attempt(c, () => setup.installSkills(names, force));
      },
    )
    .post(
      '/skills/remove',
      jsonBody(SkillInstallSchema, { message: 'Choose the skills to remove.' }),
      (c) => {
        const { names, force } = c.req.valid('json');

        return attempt(c, () => setup.removeSkills(names, force));
      },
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
    .post(
      '/models/logout',
      jsonBody(ModelLoginLogoutSchema, { message: 'Choose a model provider.' }),
      (c) =>
        attempt(c, async () => {
          await setup.models.signOut(c.req.valid('json').provider);

          return { ok: true };
        }),
    )
    .post('/models/cancel', anyBody, (c) =>
      attempt(c, async () => {
        setup.models.cancel();

        return { ok: true };
      }),
    )
    .post('/refresh', anyBody, (c) =>
      attempt(c, async () => {
        await setup.refresh();

        return { ok: true };
      }),
    );

export type SetupApp = ReturnType<typeof createSetupRoutes>;

const parseSkillSlashOnly = (input: unknown) =>
  parseRequest(
    SkillSlashOnlySchema,
    input,
    'Name a skill and whether it runs on its slash command only.',
  );

type CapabilityActions = {
  read: () => Promise<Capabilities>;
  setSkillSlashOnly: (name: string, slashOnly: boolean) => Promise<void>;
};

export const createCapabilityRoutes = ({ read, setSkillSlashOnly }: CapabilityActions) =>
  new Hono<ApiEnv>()
    .get('/capabilities', async (c) => c.json(await read()))
    .post('/capabilities/skill-slash-only', parsedBody(parseSkillSlashOnly), async (c) => {
      const { name, slashOnly } = c.req.valid('json');

      await setSkillSlashOnly(name, slashOnly);

      return c.json(await read());
    });

export type CapabilitiesApp = ReturnType<typeof createCapabilityRoutes>;
