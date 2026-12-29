import { RequestError } from '@visor/shared/responses';

import { gitIn } from '~/server/git/run';

const MOST = 200;

const RUNS_CODE = [
  /(?:^|\/)(?:package\.json|makefile|justfile|\.envrc|\.npmrc|\.mcp\.json|lefthook\.ya?ml|\.pre-commit-config\.yaml|\.gitlab-ci\.yml)$/i,
  /(?:^|\/)(?:\.husky|\.githooks|\.github\/(?:workflows|actions)|\.vscode|\.idea|\.devcontainer|\.claude)\//i,
  /(?:^|\/)(?:docker-)?compose[^/]*\.ya?ml$/i,
  /(?:^|\/)dockerfile[^/]*$/i,
  /\.config\.[cm]?[jt]s$/i,
];

export const codeFilesIn = async (project: string, base: string, commit: string) => {
  const git = gitIn(project);
  const [from, to] = await Promise.all([git.commitOf(base), git.commitOf(commit)]);

  if (!from || !to) throw new RequestError('not-found', 'That commit isn’t here.');

  const left = await git.run(['merge-base', from, to]);
  const files: string[] = [];

  await git.scan(
    [
      'diff-tree',
      '-r',
      '-z',
      '--name-only',
      '--no-renames',
      '--diff-filter=d',
      left.ok ? left.stdout.trim() : from,
      to,
    ],
    '\0',
    (path) => {
      if (files.length < MOST && RUNS_CODE.some((pattern) => pattern.test(path))) files.push(path);
    },
  );

  return files;
};
