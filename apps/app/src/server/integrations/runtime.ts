import { CLI_CAPABILITIES, type CliCapabilities, offers } from '@visor/shared/cli-capabilities';
import { savedBoard } from '@visor/shared/jira-boards';
import { linkedProjectKeys } from '@visor/shared/jira-panel';
import { WorkflowControlError } from '@visor/shared/responses';
import type { Project } from '@visor/shared/types';

import { createCliCapabilities } from '@/server/cli/capabilities';
import { cliInUse } from '@/server/cli/executable';
import { createDeploy, deployJson } from '@/server/deploy/deploy';
import { createGithubPanel } from '@/server/github/panel';
import { createPullReview } from '@/server/github/pull-review';
import { createGithubFetch } from '@/server/github/rest';
import type { InstalledTools } from '@/server/integrations/installed-tools-route';
import { createJiraView } from '@/server/jira/board-reads';
import { createJiraBoards } from '@/server/jira/boards';
import { createInProgressReader } from '@/server/jira/jira';
import { createTicketFinder } from '@/server/jira/tickets';
import { createRepositoryProvider } from '@/server/repositories/repositories';
import { type ApplicationOptions } from '@/server/runtime/options';
import { type ReadSettings } from '@/server/settings/repository';
import { searchPath } from '@/server/setup/search-path';

export const createIntegrations = (
  options: Pick<
    ApplicationOptions,
    'integrationCommands' | 'jiraReader' | 'cliCapabilities' | 'cliInUse' | 'repositoryProvider'
  >,
  readSettings: ReadSettings,
  /** Whether this machine has a sandbox, found once at startup. */
  sandbox: boolean,
) => {
  const cliCapabilities = options.cliCapabilities ?? createCliCapabilities();
  const visorInUse = options.cliInUse ?? (() => cliInUse());
  // One REST client as the owner's gh login, for job logs on the GitHub page and ticket checks.
  const githubFetch = options.integrationCommands?.github ?? createGithubFetch();

  const github = createGithubPanel(
    options.integrationCommands?.gh,
    githubFetch,
    async () => (await readSettings()).githubRepositories,
  );

  const commands = options.integrationCommands;
  const jiraRest = commands?.jiraRest;

  // A fixture command stands in for its CLI, so the demo shows every view on any machine.
  const ghInstalled = () => Boolean(commands?.gh ?? Bun.which('gh', { PATH: searchPath() }));

  // What visor offers, as its capabilities probe says; a fixture deploy offers deploys.
  const offeredBy = (offered: CliCapabilities) =>
    CLI_CAPABILITIES.filter(
      (capability) =>
        offers(offered, capability) || (capability === 'deploy' && commands?.deploy !== undefined),
    );

  // The board with Jira's id `id` when one is saved, else the default board.
  const jiraBoard = async (id?: number) => {
    const settings = await readSettings();

    return savedBoard(settings, id) ?? settings.jiraBoard;
  };

  const jiraView = jiraRest ? createJiraView(jiraRest, jiraBoard) : undefined;

  return {
    githubFetch,
    // Which provider visor picks for each repository, for Settings and where Jira tickets start.
    repositoryProvider: options.repositoryProvider ?? createRepositoryProvider(),
    jiraBoard,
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
    jiraReader: options.jiraReader ?? createInProgressReader(() => jiraBoard()),
    findTicket: createTicketFinder({
      keys: async () => {
        const { jiraBoard: board, jiraBoards = [] } = await readSettings();

        return linkedProjectKeys([board, ...jiraBoards]);
      },
      // Short, since a list of worktrees waits on it; a failure is remembered for a minute.
      exists: async (key) => jiraView?.exists(key, AbortSignal.timeout(3_000)),
    }),
  };
};

export type Integrations = ReturnType<typeof createIntegrations>;

// The GitHub view works through gh, the Jira view through Jira's REST API, both as the owner.
export const createPanels = (
  { github, jiraView }: Integrations,
  projects: () => Promise<Project[]>,
  settings: Parameters<typeof createJiraBoards>[0]['settings'],
) => {
  const jira = () => {
    if (!jiraView)
      throw new WorkflowControlError('unavailable', 'Set JIRA_API_TOKEN to use the Jira view.');

    return jiraView;
  };

  return {
    github,
    pullReview: createPullReview(github, projects),
    jira,
    jiraBoards: createJiraBoards({ view: jira, settings }),
  };
};
