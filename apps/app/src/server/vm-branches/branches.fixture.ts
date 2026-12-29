import { chmod, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';

import { commitIn, gitAt, makeRepo, removeRepos } from '~/server/git/repo.fixture';
import type { GhCommand } from '~/server/github/commands';
import type { GithubFetch } from '~/server/github/rest';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { defaultSettings } from '~/server/settings/settings';
import { createTicketGrants } from '~/server/vm-tickets/grants';
import type { TicketGrant } from '~/server/vm-tickets/grants';
import { putDevvmOnPath } from '~/server/vms/devvm.fixture';

import { createTicketWork } from './work';

export const KEY = 'PROJ-1';
export const BRANCH = 'PROJ-1-cart';
const REPOSITORY = 'github.com/acme/shop';
export const PULL = 'https://github.com/Acme/Shop/pull/7';

const { PATH, VISOR_CLI_PATH } = process.env;
const closing: (() => Promise<void>)[] = [];

export const closeBranches = async () => {
  for (const close of closing.splice(0)) await close();

  process.env.PATH = PATH;

  if (VISOR_CLI_PATH === undefined) delete process.env.VISOR_CLI_PATH;
  else process.env.VISOR_CLI_PATH = VISOR_CLI_PATH;

  await removeRepos();
};

const executable = async (path: string, script: string) => {
  await Bun.write(path, `#!/bin/sh\n${script}\n`);
  await chmod(path, 0o755);
};

type Pull = {
  url: string;
  state: string;
  title: string;
  body: string;
  baseRefName: string;
  headRefName: string;
  draft: boolean;
};

const createGithub = () => {
  const pulls: Pull[] = [];
  const changes: { method: string; path: string; body: Record<string, unknown> }[] = [];
  const state: { failsAfter?: boolean; answer?: unknown } = {};

  const gh: GhCommand = async (args, { input } = {}) => {
    const value = (name: string) => args.find((arg) => arg.startsWith(`${name}=`))?.split('=')[1];

    if (args[1] === 'graphql') {
      if (state.answer) return JSON.stringify(state.answer);

      const number = Number(value('number'));

      return JSON.stringify({
        data: {
          repository: {
            pullRequest: pulls.find(({ url }) => url.endsWith(`/pull/${number}`)) ?? null,
            pullRequests: {
              nodes: pulls.filter(
                (pull) => pull.state === 'OPEN' && pull.headRefName === value('branch'),
              ),
            },
          },
        },
      });
    }

    const [, , method = '', path = ''] = args;
    const body = JSON.parse(input ?? '{}') as Record<string, string>;

    changes.push({ method, path, body });

    if (method === 'POST') {
      pulls.push({
        url: PULL.replace('7', String(7 + pulls.length)),
        state: 'OPEN',
        title: body.title ?? '',
        body: body.body ?? '',
        baseRefName: body.base ?? '',
        headRefName: body.head ?? '',
        draft: Boolean(body.draft),
      });
    } else {
      const pull = pulls.find(({ url }) => url.endsWith(path.slice(path.indexOf('/pulls/') + 6)));

      Object.assign(pull ?? {}, body);
    }

    if (state.failsAfter) throw new Error('GitHub went away.');

    return JSON.stringify({ html_url: pulls.at(-1)?.url });
  };

  return { pulls, changes, state, gh };
};

type Options = {
  key?: string;
  workflow?: Partial<WorkflowConfig>;
  grant?: Partial<TicketGrant>;
  jira?: object;
  githubFetch?: GithubFetch;
};

// oxlint-disable-next-line visor/comments -- git runs `ssh [options] <host> <command>`
/**
 * A project with a VM's copy of it and a bare repository in place of GitHub. A stand-in `ssh`
 * answers for GitHub, and a stand-in `visor` fetches from the copy.
 */
export const openBranches = async ({
  key = KEY,
  workflow = {},
  grant = {},
  jira,
  githubFetch = () => Promise.reject(new Error('No log is read here.')),
}: Options = {}) => {
  const { root, path: project } = await makeRepo({ 'a.ts': '1\n' });
  const there = join(root, 'vm');
  const github = join(root, 'github.git');
  const bin = join(root, 'bin');
  const asked = join(root, 'asked');

  await mkdir(bin);
  gitAt(root, 'clone', '-q', '--bare', project, github);
  gitAt(root, 'clone', '-q', project, there);
  gitAt(project, 'remote', 'add', 'origin', 'git@github.com:acme/shop.git');
  gitAt(project, 'remote', 'add', 'devvm', `devvm-shop:${project}`);

  await executable(
    join(bin, 'ssh'),
    `for last; do :; done
case "$last" in
  git-receive-pack*) exec git-receive-pack ${singleQuote(github)} ;;
  git-upload-pack*) exec git-upload-pack ${singleQuote(github)} ;;
esac
exit 1`,
  );

  const reply = (result: unknown) => singleQuote(JSON.stringify({ ok: true, result }));

  await executable(
    join(bin, 'visor'),
    `cat > ${singleQuote(asked)}.$2
case "$2" in
  fetch) git -C ${singleQuote(project)} -c core.hooksPath=/dev/null -c hook.project.enabled=false fetch -q ${singleQuote(there)} '+refs/heads/*:refs/remotes/devvm/*' && echo ${reply({ repos: [], branches: [] })} ;;
  send) echo ${reply({ commit: 'a'.repeat(40) })} ;;
esac`,
  );

  await putDevvmOnPath(bin);
  process.env.VISOR_CLI_PATH = join(bin, 'visor');

  const { options } = createFixtureModels();

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'profile', 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  closing.push(() => app.close());

  const late = {
    harness: () => app.harness,
    root: () => app.root,
    context: BACKGROUND_CONTEXT,
    vmVisors: () => ({ chatInVm: async () => claims.chat }),
  };

  const claims: { chat?: never } = {};
  const vm = { clone: true };
  const grants = createTicketGrants(late);
  const onGithub = createGithub();

  const work = createTicketWork(
    {
      late,
      options: {
        integrationCommands: { gh: onGithub.gh },
        vmVisors: {
          vms: async () => [
            {
              name: 'devvm-shop',
              folder: project,
              running: true,
              clone: vm.clone,
              network: 'allowlist',
              image: 'base',
              desktop: false,
            },
          ],
        },
      },
      integrations: {
        githubFetch,
        jiraView: () => jira as never,
      },
      readSettings: async () => ({
        ...defaultSettings(),
        workflow: { ...DEFAULT_WORKFLOW, ...workflow },
      }),
    },
    grants,
  );

  await grants.give(key, {
    vm: project,
    project,
    repository: REPOSITORY,
    mode: 'auto',
    branches: [],
    ...grant,
  });

  const granted = async () => {
    const found = (await grants.all())[key];

    if (!found) throw new Error('The ticket has no grant.');

    return found;
  };

  const commit = (message: string, files: Record<string, string>) =>
    commitIn(there, message, files);

  gitAt(there, 'checkout', '-q', '-b', BRANCH);

  return {
    root,
    project,
    there,
    github,
    asked: async (command: string) => Bun.file(`${asked}.${command}`).json() as Promise<unknown>,
    vm,
    app,
    grants,
    work,
    onGithub,
    granted,
    commit,
    claim: (branch: string) => Object.assign(claims, { chat: { branch } }),
    tipOf: (where: string, branch = BRANCH) =>
      gitAt(where, 'for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`),
    bringBack: async () => work.bringBack(key, await granted()),
    publish: async (change: object = {}) => {
      const branch = gitAt(there, 'branch', '--show-current');

      return work.answers.publish(
        {
          action: 'publish',
          key,
          repository: REPOSITORY,
          branch,
          commit: gitAt(there, 'rev-parse', 'HEAD'),
          title: 'The cart remembers',
          body: 'It forgot.',
          ...change,
        },
        await granted(),
      );
    },
  };
};
