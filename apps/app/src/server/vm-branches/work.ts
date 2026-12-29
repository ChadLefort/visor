import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import { parsePullUrl } from '@visor/shared/github/github';
import { RequestError } from '@visor/shared/responses';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

import { ghAt, runInEnvironment } from '~/server/github/commands';
import { GithubError } from '~/server/github/panel-reads';
import { readJobLog } from '~/server/github/rest';
import { createCiViewService } from '~/server/integrations/ci-view';
import type { Integrations } from '~/server/integrations/runtime';
import { vmPullScope } from '~/server/integrations/ticket-ci';
import { JiraError } from '~/server/jira/panel';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { ApplicationOptions } from '~/server/runtime/options';
import { serialize } from '~/server/runtime/serialize';
import type { ReadSettings } from '~/server/settings/repository';
import type { TicketGrant, TicketGrants } from '~/server/vm-tickets/grants';
import type { TicketAction, TicketAnswer, TicketAskOf } from '~/server/vm-tickets/ticket-asks';
import type { VmVisors } from '~/server/vm-visors/service';
import { sendToVm } from '~/server/vms/vm-cli';
import { defaultBranch } from '~/server/workspaces/git-policy';

import { bringTicket } from './bring-ticket';
import { fetchFromVm } from './fetched';
import { ownerGit } from './owner-git';
import type { OwnerGit } from './owner-git';
import { publishTicket } from './publish';
import { readTicketLog, readTicketPull } from './read-pull';
import { moveTicketIssue, readTicketIssue } from './ticket-issue';
import { createWritten } from './written';

type Answers = {
  [A in TicketAction]: (ask: TicketAskOf<A>, grant: TicketGrant) => Promise<TicketAnswer<A>>;
};

export type TicketWork = {
  answers: Answers;
  sendDefaultBranch: (vm: string, project: string) => Promise<void>;
  bringBack: (key: string, grant: TicketGrant) => Promise<void>;
};

type Core = {
  late: FeatureContext & { vmVisors: () => Pick<VmVisors, 'chatInVm'> };
  options: Pick<ApplicationOptions, 'integrationCommands' | 'ciRun' | 'vmVisors'>;
  integrations: Pick<Integrations, 'githubFetch' | 'jiraView'>;
  readSettings: ReadSettings;
};

const forAgent = (error: unknown) =>
  error instanceof GithubError || error instanceof JiraError
    ? new RequestError('invalid-request', `On the owner’s computer: ${error.message}`, {
        cause: error,
      })
    : error;

const told =
  <Args extends unknown[], T>(work: (...args: Args) => Promise<T>) =>
  (...args: Args) =>
    work(...args).catch((error: unknown) => {
      throw forAgent(error);
    });

const sendDefaultBranch = async (vm: string, project: string) => {
  const found = await defaultBranch(project);

  if (!found) {
    throw new RequestError(
      'invalid-request',
      `Visor can’t tell which branch of ${project} is the default one.`,
    );
  }

  const { name, ref } = found;
  const heads = await ownerGit(project).heads();

  const from = heads.some((head) => head.name === name)
    ? name
    : await ownerGit(project).commitOf(ref);

  if (!from) throw new RequestError('invalid-request', `${project} has no commit on ${name}.`);

  await sendToVm({ folder: vm, from, branch: name });
};

const requireJira = (integrations: Core['integrations']) => {
  const view = integrations.jiraView();

  if (!view) {
    throw new RequestError(
      'invalid-request',
      'Visor on the owner’s computer can’t reach Jira without JIRA_API_TOKEN. Tell the owner.',
    );
  }

  return view;
};

export const createTicketWork = (core: Core, grants: TicketGrants): TicketWork => {
  const { late, options, integrations, readSettings } = core;
  const written = createWritten(late, grants);
  const run = options.ciRun ?? runInEnvironment;
  const github = options.integrationCommands?.gh ?? ghAt('gh');

  const fetched = (grant: TicketGrant, git: OwnerGit) =>
    fetchFromVm(grant, git, options.vmVisors?.vms);

  const inTurn = <T>({ project }: TicketGrant, work: () => Promise<T>) =>
    serialize(`vm-branches:${project}`, work);

  const ci = createCiViewService({
    resolveScope: async (key, context, pull) => {
      const grant = (await grants.all())[key];

      return grant && pull
        ? vmPullScope(
            { run, createEnv: (cwd) => new NodeExecutionEnv({ cwd }) },
            { key, grant, url: pull },
            context,
            pull,
          )
        : undefined;
    },
    run,
    readJobLog: (repository, job, signal) =>
      readJobLog(integrations.githubFetch, repository, job, signal),
  });

  return {
    answers: {
      publish: told((ask, grant) =>
        inTurn(grant, () =>
          publishTicket(
            {
              grants,
              written,
              fetched,
              github,
              workflows: async () => workflowLookup(await readSettings()),
            },
            ask,
            grant,
          ),
        ),
      ),
      pull: told(async ({ pull }) => {
        const parts = parsePullUrl(pull);

        if (!parts) throw new RequestError('invalid-request', 'That isn’t a pull request.');

        return readTicketPull(github, parts);
      }),
      log: (ask) => readTicketLog(ci, ask, late.context),
      issue: told(async (ask) => readTicketIssue(requireJira(integrations), ask)),
      move: told(async (ask) => moveTicketIssue(requireJira(integrations), ask)),
    },
    sendDefaultBranch,
    bringBack: (key, grant) =>
      inTurn(grant, () =>
        bringTicket(
          {
            written,
            fetched,
            branchInVm: async (ticket) => (await late.vmVisors().chatInVm(ticket))?.branch,
          },
          key,
          grant,
        ),
      ),
  };
};
