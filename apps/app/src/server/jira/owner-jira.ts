import { resolve } from 'node:path';

import { createJiraRest } from '~/server/jira/panel';
import {
  createJiraConfigReader,
  createJiraSiteReader,
  parseJiraLogin,
  parseJiraServer,
} from '~/server/jira/site-metadata';
import { homeDirectory } from '~/server/runtime/home';
import type { ApplicationOptions } from '~/server/runtime/options';

const jiraConfigLocation = () => ({
  configPath: process.env.JIRA_CONFIG_FILE ? resolve(process.env.JIRA_CONFIG_FILE) : undefined,
  configHome: process.env.XDG_CONFIG_HOME || resolve(homeDirectory(), '.config'),
});

const token = () => process.env.JIRA_API_TOKEN;

// The Jira view uses the jira CLI's site and login with the owner's API token.
const ownerJiraRest = (location: ReturnType<typeof jiraConfigLocation>) => {
  const readAccount = createJiraConfigReader(location, (raw) => ({
    server: parseJiraServer(raw),
    login: parseJiraLogin(raw),
  }));

  return createJiraRest({
    readAccount: async (signal) => (await readAccount(signal)) ?? {},
    token,
  });
};

export const ownerJira = (): Pick<ApplicationOptions, 'readJiraSite' | 'integrationCommands'> => {
  const location = jiraConfigLocation();

  return {
    readJiraSite: createJiraSiteReader(location),
    // Asked each time, as setup reads the owner's shell again while the backend runs.
    integrationCommands: { jiraRest: ownerJiraRest(location), jiraReady: () => Boolean(token()) },
  };
};
