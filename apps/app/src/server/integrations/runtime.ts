import { CLI_CAPABILITIES, offers } from '@visor/shared/cli/cli-capabilities';
import type { CliCapabilities } from '@visor/shared/cli/cli-capabilities';
import { savedBoard } from '@visor/shared/jira/jira-boards';
import { linkedProjectKeys } from '@visor/shared/jira/jira-panel';
import { WorkflowControlError } from '@visor/shared/responses';
import type { Project } from '@visor/shared/types';

import { createCliCapabilities } from '~/server/cli/capabilities';
import { cliInUse } from '~/server/cli/executable';
import { createDeploy, deployJson } from '~/server/deploy/deploy';
import { createGithubPanel } from '~/server/github/panel';
import { createPullChat } from '~/server/github/pull-chat';
import { createGithubFetch } from '~/server/github/rest';
import type { InstalledTools } from '~/server/integrations/installed-tools-route';
import { createJiraView } from '~/server/jira/board-reads';
import { createJiraBoards } from '~/server/jira/boards';
import { createInProgressReader } from '~/server/jira/jira';
import { createTicketFinder } from '~/server/jira/tickets';
import { createRepositoryProvider } from '~/server/repositories/repositories';
import type { ApplicationOptions } from '~/server/runtime/options';
import type { ReadSettings } from '~/server/settings/repository';
import { which } from '~/server/setup/search-path';

export const createIntegrations = (
  options: Pick<
    ApplicationOptions,
    'integrationCommands' | 'jiraReader' | 'cliCapabilities' | 'cliInUse' | 'repositoryProvider'
  >,
  readSettings: ReadSettings,
  sandbox: boolean,
) => {
  const cliCapabilities = options.cliCapabilities ?? createCliCapabilities();
  const visorInUse = options.cliInUse ?? (() => cliInUse());
  const githubFetch = options.integrationCommands?.github ?? createGithubFetch();

  const github = createGithubPanel(
    options.integrationCommands?.gh,
    githubFetch,
    async () => (await readSettings()).githubRepositories,
  );

  const commands = options.integrationCommands;
  const jiraRest = commands?.jiraRest;

  // A fixture command stands in for its CLI, so the demo shows every view on any machine.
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

  const jiraView = jiraRest ? createJiraView(jiraRest, jiraBoard) : undefined;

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
    // GitHub needs gh, and `cli` is what the app's visor offers, like deploys. `sandbox` is whether
    // this machine can run a sandboxed cron, bubblewrap on Linux. `visor` is for Settings.
    installedTools: async (): Promise<InstalledTools> => {
      const [answered, inUse] = await Promise.all([cliCapabilities(), visorInUse()]);

      return {
        gh: ghInstalled(),
        cli: offeredBy(answered),
        sandbox,
        visor: { inUse, capabilities: answered },
      };
    },
    jiraView,
    jiraReader:
      options.jiraReader ??
      (jiraView
        ? (signal) => jiraView.assigned(signal)
        : createInProgressReader(() => jiraBoard())),
    jiraTicketReader:
      !options.jiraReader && jiraView
        ? (key: string, board: Awaited<ReturnType<typeof jiraBoard>>, signal: AbortSignal) =>
            jiraView.assignedIssue(key, board, signal)
        : undefined,
    findTicket: createTicketFinder({
      keys: async () => {
        const { jiraBoard: board, jiraBoards = [] } = await readSettings();

        return linkedProjectKeys([board, ...jiraBoards]);
      },
      // Short, since a list of worktrees waits on it; a failure is remembered for a minute.
      exists: async (key) => jiraView?.exists(key, AbortSignal.timeout(3000)),
    }),
  };
};

export type Integrations = ReturnType<typeof createIntegrations>;

export const createPanels = (
  { github, jiraView }: Integrations,
  projects: () => Promise<Project[]>,
  settings: Parameters<typeof createJiraBoards>[0]['settings'],
) => {
  const jira = () => {
    if (!jiraView) {
      throw new WorkflowControlError('unavailable', 'Set JIRA_API_TOKEN to use the Jira view.');
    }

    return jiraView;
  };

  return {
    github,
    pullChat: createPullChat(github, projects),
    jira,
    jiraBoards: createJiraBoards({ view: jira, settings }),
  };
};
