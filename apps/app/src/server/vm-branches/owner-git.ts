import { getLogger } from '@logtape/logtape';
import { RequestError } from '@visor/shared/responses';

import { gitIn } from '~/server/git/run';
import type { Git, GitRun } from '~/server/git/run';
import { lastWords } from '~/server/vms/last-words';

const logger = getLogger(['visor', 'vm-branches']);

const HEADS = 'refs/heads/';

const LIST_MS = 60_000;

const PUSH_MS = 5 * 60_000;

// oxlint-disable-next-line visor/comments -- Git also runs hooks that its config names, whatever the hooks path
const withoutHooks = async (git: Git) => {
  const names = (await git.read(['config', '--null', '--name-only', '--list'])).split('\0');
  const configured = names.flatMap((name) => /^hook\.(.+)\.command$/s.exec(name)?.[1] ?? []);

  const settings = [
    ['core.hooksPath', '/dev/null'],
    ...[...new Set(configured)].map((hook) => [`hook.${hook}.enabled`, 'false']),
  ];

  const env: Record<string, string> = { GIT_CONFIG_COUNT: String(settings.length) };

  for (const [at, [name = '', value = '']] of settings.entries()) {
    env[`GIT_CONFIG_KEY_${at}`] = name;
    env[`GIT_CONFIG_VALUE_${at}`] = value;
  }

  return env;
};

type Head = { name: string; commit: string; worktree: string };

const readHeads = async (git: Git) => {
  const format = '--format=%(objectname) %(refname)%00%(worktreepath)';
  const listed = await git.read(['for-each-ref', format, HEADS], { timeout: LIST_MS });

  return listed
    .split('\n')
    .filter(Boolean)
    .map((line): Head => {
      const [ref = '', worktree = ''] = line.split('\0');
      const [commit = '', name = ''] = ref.split(' ');

      return { name: name.slice(HEADS.length), commit, worktree };
    });
};

type Change = (args: readonly string[], options?: GitRun) => ReturnType<Git['run']>;

const onOrigin = (project: string, git: Git, change: Change) => ({
  onGithub: async (branch: string) => {
    const listed = await git.run(['ls-remote', 'origin', `${HEADS}${branch}`], {
      timeout: LIST_MS,
    });

    if (!listed.ok) throw new RequestError('invalid-request', 'Git couldn’t reach GitHub.');

    return listed.stdout
      .split('\n')
      .map((line) => line.split('\t'))
      .find(([, ref]) => ref === `${HEADS}${branch}`)?.[0];
  },
  push: async (branch: string, commit: string, expected = '') => {
    const pushed = await change(
      [
        'push',
        '--no-verify',
        '--no-follow-tags',
        '--recurse-submodules=no',
        `--force-with-lease=${HEADS}${branch}:${expected}`,
        'origin',
        `${commit}:${HEADS}${branch}`,
      ],
      { timeout: PUSH_MS },
    );

    if (pushed.ok) return;

    logger.warning('Couldn’t push {branch} of {project}: {said}', {
      branch,
      project,
      said: lastWords(pushed.stderr),
    });

    // oxlint-disable-next-line visor/comments -- git starts what the server says with `remote:`, and its own lines can hold the owner's address and login
    const said = lastWords(
      pushed.stderr
        .split('\n')
        .flatMap((line) => /^remote: (.+)/.exec(line)?.[1] ?? [])
        .join('\n'),
    );

    throw new RequestError('invalid-request', `Git couldn’t push ${branch}. ${said}`.trim());
  },
});

export const ownerGit = (project: string) => {
  const git = gitIn(project);

  const change = async (args: readonly string[], options: GitRun = {}) =>
    git.run(args, { ...options, env: await withoutHooks(git) });

  return {
    commitOf: git.commitOf,
    heads: () => readHeads(git),
    move: async (branch: string, commit: string, from = '') =>
      (
        await change([
          'update-ref',
          '--create-reflog',
          '-m',
          'visor: commits from the VM',
          `${HEADS}${branch}`,
          commit,
          from,
        ])
      ).ok,
    remotes: async (remote: string) => {
      const prefix = `refs/remotes/${remote}/`;

      const listed = await git.read(['for-each-ref', '--format=%(objectname) %(refname)', prefix], {
        timeout: LIST_MS,
      });

      return new Map(
        listed
          .split('\n')
          .filter(Boolean)
          .map((line) => {
            const [commit = '', ref = ''] = line.split(' ');

            return [ref.slice(prefix.length), commit];
          }),
      );
    },
    addresses: async () => {
      const urls = await Promise.all(
        [['--all'], ['--push', '--all']].map((which) =>
          git.run(['remote', 'get-url', ...which, 'origin']),
        ),
      );

      return urls.flatMap(({ ok, stdout }) => (ok ? stdout.split('\n').filter(Boolean) : ['']));
    },
    ...onOrigin(project, git, change),
  };
};

export type OwnerGit = ReturnType<typeof ownerGit>;
