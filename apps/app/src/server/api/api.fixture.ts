import { MemoryStorage } from '@earendil-works/pi-durable';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import type { loadConfig } from '~/server/runtime/config.fixture';
import { createSettingsRepository } from '~/server/settings/repository';

import { createApiHandler } from './api';

export const signInToApi = async (
  api: ReturnType<typeof createApiHandler>,
  origin: string,
  credentials: { username: string; password: string },
) => {
  const request = (path: string, cookie?: string, init: RequestInit = {}) =>
    api.fetch(
      new Request(`${origin}${path}`, {
        ...init,
        headers: {
          Host: new URL(origin).host,
          Origin: origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
      }),
    );

  const signedIn = await request('/api/auth/sign-in', undefined, {
    method: 'POST',
    body: JSON.stringify(credentials),
  });

  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected an owner session.');

  return { request, cookie };
};

export const openProjectApi = async (
  config: ReturnType<typeof loadConfig>,
  { project, global }: { project: string; global: string },
) => {
  const owner = await createAuthFixture(config.origin);
  const settings = await createSettingsRepository(owner.store);
  const initial = await settings.read();

  await settings.update({
    revision: initial.revision,
    settings: { ...initial.settings, jiraProjects: { PROJ: [project] }, agentsRoot: global },
  });

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    settings,
  });

  const api = createApiHandler(app, config, owner.auth);
  const { request, cookie } = await signInToApi(api, config.origin, owner.credentials);

  return {
    app,
    settings,
    read: (path: string) => request(path, cookie),
    send: (path: string, body: object) =>
      request(path, cookie, { method: 'POST', body: JSON.stringify(body) }),
    close: async () => {
      await api.close();
      await app.close();
      await owner.close();
    },
  };
};
