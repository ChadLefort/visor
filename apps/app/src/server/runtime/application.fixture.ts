import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai/providers/faux';

import { ProjectsDoc } from '~/server/chats/projects';
import { fakeCodeIndexes } from '~/server/code/search/code-index.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import type { ApplicationModelsOptions } from '~/server/models/model-runtime';
import { createMemorySettings } from '~/server/settings/settings.fixture';
import { createSpeech } from '~/server/speech/speech';
import { BoardDoc } from '~/server/workflow/documents';

import { openApplication } from './application';
import type { Application } from './application';
import type { ApplicationOptions } from './options';

export const FIXTURE_OWNER = {
  id: 'fixture-owner',
  username: 'fixture.owner',
  name: 'Fixture Owner',
};

export const seedProjects = (app: Application, paths: readonly string[]) =>
  app.root.commit(async (tx) => {
    const { projects } = await tx.doc(ProjectsDoc, app.root.id);

    for (const path of paths) projects[path] ??= { addedAt: new Date(0).toISOString() };
  }, BACKGROUND_CONTEXT);

// oxlint-disable-next-line visor/comments
// The temp directory tests make their directories in stands for the owner's home, so a project or directory
// chat can be one of them, and nothing reaches the process's own home.
const FIXTURE_HOME = realpathSync(tmpdir());

/**
 * A fixture's Jira repository is one of its projects, as Settings offers only projects for it, so
 * tests that set one can work there without adding it.
 */
export const openFixtureApplication = async ({
  modelOptions,
  ...input
}: Omit<ApplicationOptions, 'settings' | 'secrets'> &
  Partial<Pick<ApplicationOptions, 'settings' | 'secrets'>>) => {
  const app = await openApplication({
    owner: FIXTURE_OWNER,
    settings: createMemorySettings(input.config),
    secrets: createMemorySecretRows(),
    // No tools, so tests never run this machine's Whisper or Piper or download a voice.
    speech: (chosenVoice) =>
      createSpeech({
        folder: join(dirname(input.config.database), 'voice'),
        tools: {},
        chosenVoice,
      }),
    // FFF's indexes with a stand-in watcher, so no test holds a native one.
    codeFinders: { open: fakeCodeIndexes().open },
    home: FIXTURE_HOME,
    // A CLI from before the probe, so no test asks this checkout's visor.
    cliCapabilities: async () => ({ status: 'missing' }),
    cliInUse: async () => ({ source: 'checkout' }),
    cloneRepository: async () => {
      throw new Error('Tests clone only with a cloner of their own.');
    },
    runCommand: async () => {
      throw new Error('Tests run owner-allowed commands only with a runner of their own.');
    },
    // A CLI that can't say, so no test asks this checkout's visor about a repository.
    repositoryProvider: async () => undefined,
    // Keep fixture apps off the live push relay.
    apnsRelayUrl: '',
    ...input,
    modelOptions: {
      ...modelOptions,
      providerUsage: { transport: async () => null, ...modelOptions?.providerUsage },
    },
  });

  const linked = [...new Set(Object.values(input.config.jiraProjects ?? {}).flat())];

  if (linked.length) await seedProjects(app, linked);

  return app;
};

export const createFixtureModels = (tokensPerSecond = Infinity) => {
  const faux = fauxProvider({
    provider: 'fixture',
    models: [{ id: 'fixture', reasoning: true }],
    tokensPerSecond,
  });

  faux.setResponses(
    Array.from({ length: 100 }, () =>
      fauxAssistantMessage('Fixture response. No external action or verified evidence.'),
    ),
  );

  const models = createModels();

  models.setProvider(faux.provider);

  const options: ApplicationModelsOptions = {
    createRuntime: async () =>
      Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
    readGlobalSettings: () => ({ defaultProvider: 'fixture', defaultModel: 'fixture' }),
  };

  return { options, faux };
};

export const settleChat = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];
  const conversation = id && (await app.harness.conversation(id, BACKGROUND_CONTEXT));

  if (!conversation) throw new Error(`No conversation for ${key}.`);

  await conversation.waitForIdle(BACKGROUND_CONTEXT);
};
