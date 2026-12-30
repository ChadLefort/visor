import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { setGitIdentity } from '~/server/git/repo.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import { openDemoApi } from '../api.fixture';
import { demoArguments } from '../arguments';
import { createDemoJira } from '../jira/jira';
import { DEMO_JIRA_LOGIN } from '../jira/login';
import { answerAsMachines, demoLinkedSecrets } from '../linked';
import { createDemoModels } from '../models';
import { createDemoGh } from '../pulls/gh';
import { createDemoResponder, demoScenarios } from '../script';
import { sealedOverrides } from '../sealed';
import { createPartMachines } from '../split-parts/machines';
import { createDemoRepository, demoManagedCli } from '../workspace';
import { demoStories } from './stories';

setGitIdentity();

export const storiesOf = (flags: string[], repository: string) => {
  const options = demoArguments(flags);

  if (options.help) throw new Error('These flags ask for help.');

  return { options, stories: demoStories(options, repository) };
};

export const openStory = async (...flags: string[]) => {
  let repository = '';

  const demo = await openDemoApi(async (paths, config) => {
    repository = join(paths.home, 'development', 'test-chambers');

    const { options, stories } = storiesOf(flags, repository);
    const { 'needs-story': needsStory, 'open-ticket': openTicket } = options;

    await mkdir(repository, { recursive: true });
    await createDemoRepository(repository, { files: stories.files });

    const work = options['split-parts']
      ? await createPartMachines(
          repository,
          paths.root,
          (url) => demo.app.link.heardChange(url),
          0.02,
        )
      : undefined;

    const openedPulls = new Map<number, string>();

    const scenarios = demoScenarios('http://127.0.0.1:9', {
      needsStory,
      openTicket,
      openedPulls,
    });

    const settings = createMemorySettings(config);
    const secrets = createMemorySecretRows({ jira: DEMO_JIRA_LOGIN });
    const { revision, settings: values } = await settings.read();

    await settings.update({ revision, settings: { ...values, ...stories.settings } });

    return {
      settings,
      modelOptions: createDemoModels(
        createDemoResponder(scenarios, repository, stories.replies),
        Infinity,
        stories.models,
      ),
      managedCli: () => demoManagedCli(),
      integrationCommands: {
        gh: createDemoGh(0, { needsStory, openedPulls }),
        jiraRest: () => createDemoJira(0, stories.cards).rest,
      },
      secrets: options.linked ? demoLinkedSecrets(secrets, stories.machines) : secrets,
      ...(options.linked
        ? {
            linkFetch: answerAsMachines(config.origin, { work, reports: stories.reports }),
          }
        : {}),
      ...sealedOverrides({ ...paths, playCommand: stories.play(() => demo.app) }),
    };
  });

  await demo.app.projects.addProjects({ paths: [repository] });

  return { ...demo, repository, stories: storiesOf(flags, repository).stories };
};
