import { CLI_CAPABILITIES, offers } from '@visor/shared/cli/cli-capabilities';
import type { CliCapabilities } from '@visor/shared/cli/cli-capabilities';
import { savedBoard } from '@visor/shared/jira/jira-boards';
import { linkedProjectKeys } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import type { Project } from '@visor/shared/projects/projects';
import { RequestError } from '@visor/shared/responses';

import { createCliCapabilities } from '~/server/cli/capabilities';
import { cliInUse } from '~/server/cli/executable';
import { createDeploy, deployJson } from '~/server/deploy/deploy';
import { createGithubPanel } from '~/server/github/panel';
import { createPullChat } from '~/server/github/pull-chat';
import { createGithubFetch } from '~/server/github/rest';
import type { InstalledTools } from '~/server/integrations/installed-tools-route';
import type { Panels } from '~/server/integrations/panel-http';
import { createJiraView } from '~/server/jira/board-reads';
import type { JiraView } from '~/server/jira/board-reads';
import { createJiraBoards } from '~/server/jira/boards';
import { JIRA_NOT_CONNECTED, JiraReadFailure } from '~/server/jira/jira';
import type { JiraReader } from '~/server/jira/jira';
import type { JiraLogins } from '~/server/jira/login';
import type { JiraRest } from '~/server/jira/panel';
import { createTicketFinder } from '~/server/jira/tickets';
import { which } from '~/server/processes/search-path';
import { createRepositoryProvider } from '~/server/repositories/repositories';
import type { ApplicationOptions } from '~/server/runtime/options';
import type { ReadSettings } from '~/server/settings/repository';

const createJiraViews = (
  jiraRest: JiraLogins['rest'],
  jiraBoard: (id?: number) => Promise<JiraBoard>,
) => {
  let made: { rest: JiraRest; view: JiraView } | undefined;

  return () => {
    const rest = jiraRest();

    if (!rest) made = undefined;
    else if (made?.rest !== rest) made = { rest, view: createJiraView(rest, jiraBoard) };

    return made?.view;
  };
};

export const createIntegrations = (
  options: Pick<
    ApplicationOptions,
    | 'integrationCommands'
    | 'jiraReader'
    | 'cliCapabilities'
    | 'cliInUse'
    | 'repositoryProvider'
    | 'vms'
  >,
  readSettings: ReadSettings,
  jiraRest: JiraLogins['rest'],
) => {
  const cliCapabilities = options.cliCapabilities ?? createCliCapabilities();
  const visorInUse = options.cliInUse ?? cliInUse;
  const githubFetch = options.integrationCommands?.github ?? createGithubFetch();

  const github = createGithubPanel(
    options.integrationCommands?.gh,
    githubFetch,
    async () => (await readSettings()).githubRepositories,
  );

  const commands = options.integrationCommands;

  const ghInstalled = () => Boolean(commands?.gh ?? which('gh'));

  const offeredBy = (offered: CliCapabilities) =>
    CLI_CAPABILITIES.filter(
      (capability) =>
        offers(offered, capability) || (capability === 'deploy' && commands?.deploy !== undefined),
    );

  const jiraBoard = async (id?: number) => {
    const settings = await readSettings();

    return savedBoard(settings, id) ?? settings.jiraBoard;
  };

  const jiraView = createJiraViews(jiraRest, jiraBoard);

  const readAssigned: JiraReader = async (signal, board) => {
    const view = jiraView();

    if (!view) throw new JiraReadFailure('token');

    return view.assigned(board, signal);
  };

  return {
    cliCapabilities,
    githubFetch,
    repositoryProvider: options.repositoryProvider ?? createRepositoryProvider(),
    jiraBoard,
    ghInstalled,
    github,
    deploy: createDeploy(commands?.deploy ?? deployJson(), async () =>
      offeredBy(await cliCapabilities()).includes('deploy'),
    ),
    installedTools: async (): Promise<InstalledTools> => {
      const [answered, inUse] = await Promise.all([cliCapabilities(), visorInUse()]);

      return {
        gh: ghInstalled(),
        cli: offeredBy(answered),
        vm:
          options.vms !== undefined ||
          (offers(answered, 'vm-copies') && which('devvm') !== undefined),
        visor: { inUse, capabilities: answered },
      };
    },
    jiraView,
    jiraLogin: jiraRest,
    jiraReader: options.jiraReader ?? readAssigned,
    jiraTicketReader: () => (options.jiraReader ? undefined : jiraView()?.assignedIssue),
    findTicket: createTicketFinder({
      keys: async () => {
        const { jiraBoard: board, jiraBoards = [] } = await readSettings();

        return linkedProjectKeys([board, ...jiraBoards]);
      },
      // Short, since a list of worktrees waits on it; a failure is remembered for a minute.
      exists: async (key) => jiraView()?.exists(key, AbortSignal.timeout(3000)),
    }),
  };
};

export type Integrations = ReturnType<typeof createIntegrations>;

export const requireJiraView = (view: JiraView | undefined) => {
  if (!view) throw new RequestError('unavailable', JIRA_NOT_CONNECTED);

  return view;
};

export const createPanels = (
  { github, jiraView }: Integrations,
  jiraLogins: Panels['jiraLogins'],
  projects: () => Promise<Project[]>,
  settings: Parameters<typeof createJiraBoards>[0]['settings'],
) => {
  const jira = () => requireJiraView(jiraView());

  return {
    github,
    pullChat: createPullChat(github, projects),
    jira,
    jiraLogins,
    jiraBoards: createJiraBoards({ view: jira, settings }),
  };
};
