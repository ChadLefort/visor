import { resolve } from 'node:path';

import { createJiraRest } from '@/server/jira/panel';
import {
  createJiraConfigReader,
  createJiraSiteReader,
  parseJiraLogin,
  parseJiraServer,
} from '@/server/jira/site-metadata';
import { homeDirectory } from '@/server/runtime/home';
import { type ApplicationOptions } from '@/server/runtime/options';

const jiraConfigLocation = () => ({
  configPath: process.env.JIRA_CONFIG_FILE ? resolve(process.env.JIRA_CONFIG_FILE) : undefined,
  configHome: process.env.XDG_CONFIG_HOME || resolve(homeDirectory(), '.config'),
});

// The Jira view uses the jira CLI's site and login with the owner's API token, when one is set.
const ownerJiraRest = (location: ReturnType<typeof jiraConfigLocation>) => {
  if (!process.env.JIRA_API_TOKEN) return undefined;

  const readAccount = createJiraConfigReader(location, (raw) => ({
    server: parseJiraServer(raw),
    login: parseJiraLogin(raw),
  }));

  return createJiraRest({
    readAccount: async (signal) => (await readAccount(signal)) ?? {},
    token: () => process.env.JIRA_API_TOKEN,
  });
};

/** The owner's Jira, as the jira CLI's config and `JIRA_API_TOKEN` describe it. */
export const ownerJira = (): Pick<ApplicationOptions, 'readJiraSite' | 'integrationCommands'> => {
  const location = jiraConfigLocation();

  return {
    readJiraSite: createJiraSiteReader(location),
    integrationCommands: { jiraRest: ownerJiraRest(location) },
  };
};
