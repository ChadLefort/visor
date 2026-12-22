import { join } from 'node:path';

import type { Extension } from '@earendil-works/pi-durable';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { openFixtureApplication, seedProjects } from '~/server/runtime/application.fixture';
import { defaultSettings } from '~/server/settings/settings';
import { createSpeech } from '~/server/speech/speech';

import { linkToCake } from '../stand-ins/linked';
import type { EvalCase } from './case';

export const PROVIDER = 'claude-code';
export const THINKING = 'medium' as const;

export type Setup = {
  model: string;
  codemode: boolean;
  root: string;
  profile: string;
};

const linkOptions = () => {
  const { secrets, linkFetch } = linkToCake();

  return { secrets: createMemorySecretRows(secrets), linkFetch };
};

export const openVisor = async (
  { where, ticket, otherProject, linked }: EvalCase,
  { model, codemode, root, profile }: Setup,
  extension: Extension,
) => {
  const projects = [root, ...(otherProject ? [`${root}-other`] : [])];

  const app = await openFixtureApplication({
    config: {
      ...defaultSettings(),
      database: join(profile, 'state.sqlite'),
      jiraProjects: ticket ? { PROJ: projects } : {},
      skillsRoot: join(profile, 'skills'),
      agentsRoot: join(profile, 'agents'),
      disabledTools: codemode ? [] : [TOOL_NAMES.codemode],
      provider: PROVIDER,
      model,
      thinkingLevel: THINKING,
    },
    storage: new MemoryStorage(),
    home: profile,
    codeFinders: undefined,
    extensions: [extension],
    speech: (choices) => {
      const speech = createSpeech({ folder: join(profile, 'voice'), tools: {}, ...choices });

      return { ...speech, recentStatus: () => ({ ...speech.recentStatus(), speaking: true }) };
    },
    modelOptions: {
      readGlobalSettings: () => ({
        defaultProvider: PROVIDER,
        defaultModel: model,
        defaultThinkingLevel: THINKING,
      }),
    },
    ...(linked ? linkOptions() : {}),
  });

  if (where === 'project') await seedProjects(app, [root]);

  return app;
};
