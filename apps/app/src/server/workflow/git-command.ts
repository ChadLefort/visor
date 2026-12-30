import { optionValues, plainWords } from './command-options';

const GIT_OPTIONS_WITH_VALUE = new Set([
  '-C',
  '-c',
  '--config-env',
  '--git-dir',
  '--work-tree',
  '--namespace',
]);

// Options before the subcommand that only say where to look. Others, like `-c` setting
// `diff.external` or `core.fsmonitor`, can make any subcommand run a program.
const SAFE_GIT_OPTIONS = new Set([
  '-C',
  '-P',
  '--no-pager',
  '--git-dir',
  '--work-tree',
  '--no-optional-locks',
]);

// Options before `push` that only say where to look. A push is stricter than a read: --git-dir and
// --work-tree change which branch it sends, so they stay out.
export const PUSH_GIT_OPTIONS = new Set([
  '-C',
  '-P',
  '-p',
  '--no-pager',
  '--paginate',
  '--no-optional-locks',
]);

export const gitCommand = (words: string[]) => {
  let at = 1;
  let plain = true;
  const dirs: string[] = [];

  while (at < words.length) {
    const word = words[at];

    if (!word?.startsWith('-')) break;

    const [option = ''] = word.split('=');
    const next = words[at + 1];

    if (word === '-C' && next !== undefined) dirs.push(next);

    plain &&= SAFE_GIT_OPTIONS.has(option);
    at += GIT_OPTIONS_WITH_VALUE.has(word) ? 2 : 1;
  }

  const [subcommand, ...args] = words.slice(at);

  return { subcommand, args, plain, dirs, options: words.slice(1, at) };
};

// oxlint-disable-next-line visor/comments -- git runs an unknown name as an alias or a git-* program
// git's own commands, plus Git LFS. Any other name is an alias or a `git-*` program, which could
// run anything, and the plumbing that pushes, like send-pack, isn't here either.
export const GIT_SUBCOMMANDS = new Set([
  'add',
  'am',
  'annotate',
  'apply',
  'archive',
  'bisect',
  'blame',
  'branch',
  'bundle',
  'cat-file',
  'check-attr',
  'check-ignore',
  'check-mailmap',
  'check-ref-format',
  'checkout',
  'cherry',
  'cherry-pick',
  'clean',
  'clone',
  'commit',
  'commit-graph',
  'commit-tree',
  'config',
  'count-objects',
  'describe',
  'diff',
  'diff-files',
  'diff-index',
  'diff-tree',
  'fetch',
  'for-each-ref',
  'format-patch',
  'fsck',
  'gc',
  'grep',
  'hash-object',
  'help',
  'init',
  'interpret-trailers',
  'lfs',
  'log',
  'ls-files',
  'ls-remote',
  'ls-tree',
  'maintenance',
  'merge',
  'merge-base',
  'merge-file',
  'merge-tree',
  'mktree',
  'mv',
  'name-rev',
  'notes',
  'prune',
  'pull',
  'push',
  'range-diff',
  'read-tree',
  'rebase',
  'reflog',
  'remote',
  'repack',
  'replace',
  'rerere',
  'reset',
  'restore',
  'rev-list',
  'rev-parse',
  'revert',
  'rm',
  'shortlog',
  'show',
  'show-branch',
  'show-ref',
  'sparse-checkout',
  'stash',
  'status',
  'stripspace',
  'submodule',
  'switch',
  'symbolic-ref',
  'tag',
  'update-index',
  'update-ref',
  'var',
  'verify-commit',
  'verify-tag',
  'version',
  'whatchanged',
  'worktree',
  'write-tree',
]);

// The commands git runs itself, through a shell: rebase's `--exec`, `submodule foreach` and
// `bisect run`.
export const gitScripts = (words: string[]) => {
  const { subcommand, args } = gitCommand(words);

  if (subcommand === 'rebase') return optionValues(args, '-x', '--exec');

  const [action] = plainWords(args);
  const after = args.slice(args.indexOf(action ?? '') + 1);
  const start = after.findIndex((arg) => !arg.startsWith('-'));

  if (
    (subcommand === 'submodule' && action === 'foreach') ||
    (subcommand === 'bisect' && action === 'run')
  ) {
    return start === -1 ? [] : [after.slice(start).join(' ')];
  }

  return [];
};
