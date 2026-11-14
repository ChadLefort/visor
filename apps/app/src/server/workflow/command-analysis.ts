import { realpathSync } from 'node:fs';
import { basename, resolve } from 'node:path';

import { has, optionValue, optionValues, plainWords } from './command-options';
import { GIT_SUBCOMMANDS, gitCommand } from './git-command';
import {
  commands,
  commandStart,
  commandWords,
  DIALECT_SHELLS,
  dialectProblem,
  FOREIGN_SHELLS,
  invocations,
  parsed,
  shellInput,
  SHELLS,
  toolName,
} from './shell-execution';
import { expandHome } from './workspace-paths';

// What jira-cli's issues, epics and sprints read, under each name it takes for the verb.
export const JIRA_READS: Record<string, readonly string[]> = {
  issue: ['view', 'show', 'list', 'lists', 'ls', 'search'],
  epic: ['list', 'lists', 'ls'],
  sprint: ['list', 'lists', 'ls'],
};

// Where a refspec lands: `feature:main`, `HEAD:refs/heads/main`, `HEAD:heads/main` and `main` all
// land on main.
export const pushTarget = (refspec: string) =>
  (refspec.split(':').at(-1) ?? '').replace(/^(?:refs\/)?heads\//, '');

const PUSH_OPTIONS_WITH_VALUE = new Set([
  '-o',
  '--push-option',
  '--repo',
  '--receive-pack',
  '--exec',
]);

// A push's own words, past the values of its options: its remote, then its refspecs. With
// `--repo` the first is still the remote, since git lets it win.
export const pushWords = (args: string[]) =>
  args.filter(
    (arg, index) => !arg.startsWith('-') && !PUSH_OPTIONS_WITH_VALUE.has(args[index - 1] ?? ''),
  );

export const pushRefspecs = (args: string[]) => pushWords(args).slice(1);

// Variables that point git at another repository or another git.
const GIT_LOCATION = /^GIT_(?:DIR|WORK_TREE|COMMON_DIR|NAMESPACE|EXEC_PATH)=/;

const CHECKED_OUT = new Set(['HEAD', '@']);

// `git push`, `git push origin` and `git push origin HEAD` send the branch checked out, which is
// the default branch when the folder is on it. `--tags` alone sends only tags.
const pushesCheckedOut = (args: string[]) => {
  const refspecs = pushRefspecs(args);

  if (!refspecs.length) return !has(args, '--tags');

  return refspecs.some((spec) => CHECKED_OUT.has(pushTarget(spec)));
};

// Merges straight at the API, by REST or GraphQL.
export const API_MERGES = /\/merges?\b|\b(?:mergePullRequest|enablePullRequestAutoMerge)\b/;

const GH_VALUES = new Set(['-R', '--repo']);

const BUN_VALUES = new Set(['--cwd']);

// The deploy capability's commands: `deploy-json`, which a visor that deploys answers for Visor, and
// `deploy`, the command such a visor offers people.
const VISOR_DEPLOYS = new Set(['deploy', 'deploy-json']);

// visor by name or path, or the checkout's launcher or entry, in `apps/cli` or `cli/visor` before
// the apps/ move.
const VISOR_ENTRIES = ['visor', 'visor.ts', 'visor/src/index.ts', 'apps/cli/src/index.ts'];

// A Mac's volumes ignore letter case unless formatted otherwise, so names compare that way there.
const sameName = (a: string, b: string) =>
  process.platform === 'darwin' ? a.toLowerCase() === b.toLowerCase() : a === b;

/** The file a path or link leads to; undefined when there's none, so the guard never throws. */
const realFile = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
};

/** The file a command runs: its path, or the first match on PATH, as the shell finds it. */
const commandFile = (name: string) =>
  name.includes('/')
    ? realFile(expandHome(name))
    : (Bun.which(name, { PATH: process.env.PATH ?? '' }) ?? undefined);

// The visor the owner names with VISOR_CLI_PATH, which agents are handed, can have a file name of
// its own, and be called by another: through a link or a copy of the link on PATH, or by the file
// a link points at. Names compare first, and only a name that differs costs a look at the disk.
const ownVisor = (name: string, named = process.env.VISOR_CLI_PATH) => {
  if (!named || !name) return false;

  if (sameName(name, named) || sameName(basename(name), basename(named))) return true;

  const own = realFile(named);
  const file = own && commandFile(name);

  return Boolean(file) && realFile(file ?? '') === own;
};

// visor's entry points: the command, the checkout's `bin/visor.ts` and `src/index.ts` (in
// `apps/cli`, or `cli/visor` before the apps/ move), and the `dev` script.
const VISOR_SCRIPT = /(?:^|\/)(?:visor(?:\.ts)?|dev|(?:visor|apps\/cli)\/src\/index\.ts)$/;

// A JavaScript or TypeScript file, which a visor of your own run from its source is, whatever its
// entry is called.
const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;

// What runs a script: bun and node, and the runners that hand it to one.
const SCRIPT_RUNNERS = ['bun', 'bunx', 'npx', 'node', 'tsx'];

// Words before the script itself: a package runner's subcommand, or the runner it starts.
const RUNNER_WORDS = new Set(['run', 'x', 'exec', 'tsx', 'node', 'bun', 'ts-node']);

const deploys = (sub: string | undefined) => VISOR_DEPLOYS.has(sub ?? '');

// visor itself, by any path or through bunx, and the owner's own visor; the checkout's scripts, like
// `bun bin/visor.ts`, or the `dev` script, `bun dev` and `bun run --cwd ../visor dev`; and any
// script, run through a runner or by its path, whose first word is a deploy, since that's how a
// visor of your own runs from its source.
export const visorDeploys = (script: string) => {
  const direct = commands(script).some((words) => {
    const [name = '', ...args] = commandWords(words);

    return (
      (VISOR_ENTRIES.some((entry) => name === entry || name.endsWith(`/${entry}`)) ||
        SCRIPT_FILE.test(name) ||
        ownVisor(name)) &&
      deploys(plainWords(args)[0])
    );
  });

  const throughRunner = SCRIPT_RUNNERS.some((runner) =>
    invocations(script, runner).some(([, ...args]) => {
      const words = plainWords(args, BUN_VALUES);
      const at = words.findIndex((word) => !RUNNER_WORDS.has(word));
      const entry = words[at] ?? '';

      return (VISOR_SCRIPT.test(entry) || SCRIPT_FILE.test(entry)) && deploys(words[at + 1]);
    }),
  );

  return direct || throughRunner;
};

// Straight at the API, through gh's `api` or a plain HTTP client.
export const API_DEPLOYS = /\/dispatches\b/;

// Any re-run path at all, however its repository and id are written: on the command's whole text,
// since an id from `$(cat id)` spans words.
const API_RERUN = /\/actions\/(runs|jobs)\/(.*?)\/rerun/g;

// A repository named outright; gh's own `{owner}/{repo}` placeholders mean the worktree's.
// Read from the text just before `/actions/`.
const API_REPO = /(?:^|[\s/])repos\/([^\s/]+)\/([^\s/]+)$/;

const NAME = /^[\w.-]+$/;

export const apiCalls = (script: string) =>
  [
    ...invocations(script, 'gh').filter(([, ...args]) => plainWords(args, GH_VALUES)[0] === 'api'),
    ...invocations(script, 'curl'),
    ...invocations(script, 'wget'),
  ].map((words) => words.join(' '));

/**
 * A run or job an agent's command re-runs, and the repository when the command names one.
 * `unknown` marks one whose repository can't be read, like a shell variable, so it can't be checked.
 */
export type RerunTarget = { run?: string; job?: string; repo?: string; unknown?: true };

/** Every run or job the command re-runs, by `gh run rerun` or straight at the API. */
export const rerunTargets = (script: string): RerunTarget[] => {
  const fromGh = invocations(script, 'gh').flatMap(([, ...args]): RerunTarget[] => {
    const words = plainWords(args, new Set([...GH_VALUES, '--job', '-j']));

    if (words[0] !== 'run' || words[1] !== 'rerun') return [];

    const repo = optionValue(args, '-R', '--repo');
    const job = optionValue(args, '--job', '-j');
    const where = repo ? { repo } : {};

    // Without an id, gh asks which run to re-run, so there's nothing to check and it's refused.
    return [job ? { job, ...where } : { run: words[2] ?? '', ...where }];
  });

  const fromApi = apiCalls(script).flatMap((call) =>
    [...call.matchAll(API_RERUN)].map((found): RerunTarget => {
      const [, kind, id = ''] = found;
      const target = kind === 'jobs' ? { job: id } : { run: id };
      const named = API_REPO.exec(call.slice(0, found.index));
      const placeholders = named?.[1] === '{owner}' && named[2] === '{repo}';

      if (placeholders) return target;

      if (named?.[1] && named[2] && NAME.test(named[1]) && NAME.test(named[2]))
        return { ...target, repo: `${named[1]}/${named[2]}` };

      // `repositories/<id>/`, a variable or anything else the lookup can't name.
      return { ...target, unknown: true };
    }),
  );

  return [...fromGh, ...fromApi];
};

/** A push and the folder it runs in, undefined when the script moves somewhere it can't follow. */
type ScriptPush = { dir: string | undefined; checkedOut: boolean; targets: string[] };

// Where `cd` or `pushd` lands; `cd -`, a bare `pushd` and `popd` go back to a folder it doesn't
// track.
const movedTo = (dir: string | undefined, name: string, args: string[]) => {
  const [target] = args.filter((arg) => arg === '-' || !arg.startsWith('-'));

  if (name === 'popd' || target === '-' || (name === 'pushd' && target === undefined))
    return undefined;

  return dir === undefined ? undefined : resolve(dir, expandHome(target ?? '~'));
};

// A wrapper's option that runs the command in another folder: env's `-C` and sudo's `-D`.
const movesFolder = (wrappers: string[]) =>
  wrappers.some((word) => /^-[a-zA-Z]*[CD]/.test(word) || has([word], '--chdir'));

// Every push and the folder it runs in: the agent's, moved by each `cd` before the push and by
// git's own `-C`.
export const scriptPushes = (script: string, cwd: string) => {
  let dir: string | undefined = cwd;
  const pushes: ScriptPush[] = [];

  for (const words of commands(script)) {
    const [name = '', ...args] = commandWords(words);
    const git = toolName(name) === 'git' ? gitCommand([name, ...args]) : undefined;

    if (['cd', 'pushd', 'popd'].includes(name)) dir = movedTo(dir, name, args);

    if (git?.subcommand === 'push')
      pushes.push({
        dir:
          dir === undefined || movesFolder(words.slice(0, commandStart(words)))
            ? undefined
            : resolve(dir, ...git.dirs.map(expandHome)),
        checkedOut: pushesCheckedOut(git.args),
        targets: pushWords(git.args).map(pushTarget),
      });
  }

  return pushes;
};

// gh's own subcommand, its first two words, so a title or body that says them doesn't count.
export const ghSubcommands = (script: string) =>
  invocations(script, 'gh').map(([, ...args]) => plainWords(args, GH_VALUES).slice(0, 2).join(' '));

// A word whose value isn't known until it runs: it still holds `$` or a backtick once quotes are
// resolved, or, for `dynamic`, a pattern too. Words don't say which parts were quoted, so a quoted
// `'$x'` counts as well.
const EXPANDS = /[$`]/;

const PATTERN = /[*?[]|[@+!]\(/;

export const expands = (word: string) => EXPANDS.test(word);

export const dynamic = (word: string) => expands(word) || PATTERN.test(word);

const NAME_UNKNOWN = 'a command name from a variable, substitution or pattern';

const ARGS_UNKNOWN = "a variable, substitution or xargs' input to decide what a tool does";

const PUSH_UNREAD =
  "a push whose branch comes from a variable, substitution, pattern or xargs' input";

const VISOR_NAMES = /(?:^|\/)(?:visor(?:\.ts)?|visor\/src\/index\.ts)$/;

const GIT_UNKNOWN = 'a git command Visor doesn’t know, which could be an alias';

// git's options before the subcommand that can make one subcommand another: `-c alias.p=push`,
// and names that aren't git's own, like an alias defined in its config.
const gitUnreadable = (args: string[]) => {
  const { subcommand, options } = gitCommand(['git', ...args]);

  if (
    options.some((option) => /alias\./i.test(option)) ||
    (has(options, '-c', '--config-env') && options.some(expands))
  )
    return 'a git alias';

  if (subcommand !== undefined && dynamic(subcommand)) return ARGS_UNKNOWN;

  if (subcommand !== undefined && !GIT_SUBCOMMANDS.has(subcommand)) return GIT_UNKNOWN;

  return subcommand === 'push' && args.some(dynamic) ? PUSH_UNREAD : undefined;
};

// visor's deploys through bun: both the script name and its subcommand must be readable.
const bunUnreadable = (args: string[]) => {
  const [first = '', second = '', third = ''] = plainWords(args, BUN_VALUES);
  const [entry, sub] = first === 'run' ? [second, third] : [first, second];

  return dynamic(entry) || (VISOR_SCRIPT.test(entry) && dynamic(sub)) ? ARGS_UNKNOWN : undefined;
};

// The words that decide whether a tool merges, deploys, pushes or changes Jira, which have to be read.
const TOOL_CHECKS: Record<string, (args: string[]) => string | undefined> = {
  git: gitUnreadable,
  gh: (args) => {
    const words = plainWords(args, GH_VALUES);

    if (words.slice(0, 2).some(dynamic)) return ARGS_UNKNOWN;

    return words[0] === 'api' && words.some(expands) ? ARGS_UNKNOWN : undefined;
  },
  jira: (args) => {
    const { group, verb } = jiraCommand(['jira', ...args]);

    return dynamic(group) || dynamic(verb) ? ARGS_UNKNOWN : undefined;
  },
  visor: (args) => (dynamic(plainWords(args)[0] ?? '') ? ARGS_UNKNOWN : undefined),
  bun: bunUnreadable,
  bunx: bunUnreadable,
  npx: bunUnreadable,
};

const GIT_CONFIG_ENV = /^GIT_CONFIG_(?:COUNT|PARAMETERS|KEY_\d+|VALUE_\d+)=/;

const unreadableCommand = (words: string[]) => {
  const wrappers = words.slice(0, commandStart(words));
  const [name = '', ...args] = commandWords(words);
  const tool = VISOR_NAMES.test(name) || ownVisor(name) ? 'visor' : (name.split('/').at(-1) ?? '');

  if (words.some((word) => GIT_CONFIG_ENV.test(word))) return 'git config set in the environment';

  if (
    wrappers.some((word) => toolName(word) === 'env') &&
    wrappers.some((word) => /^-[a-zA-Z]*S/.test(word) || has([word], '--split-string'))
  )
    return 'env to split a string into a command';

  if (!name) return undefined;

  if (name !== '[' && dynamic(name)) return NAME_UNKNOWN;

  if (['eval', 'source', '.'].includes(name) && args.some(dynamic))
    return `${name} on a variable or substitution`;

  if (name === 'alias' && args.some((arg) => arg.includes('='))) return 'an alias';

  if (SHELLS.has(tool) && shellInput(args) === 'input')
    return 'a shell that reads its script from input';

  if (DIALECT_SHELLS.has(tool) || FOREIGN_SHELLS.has(tool)) {
    const problem = dialectProblem(tool, args);

    if (problem) return problem;
  }

  return Object.hasOwn(TOOL_CHECKS, tool) ? TOOL_CHECKS[tool]?.(args) : undefined;
};

// Why the guard can't tell what a script runs: syntax the parser won't trust, or a command
// whose name or deciding words are only known when it runs.
export const unreadable = (script: string) => {
  for (const { words, unsupported } of parsed(script)) {
    const problem = unsupported[0] ?? unreadableCommand(words);

    if (problem) return problem;
  }

  return undefined;
};

// jira-cli's options that take a value; they can come before the group or the verb.
const JIRA_VALUES = new Set(['-p', '--project', '-c', '--config']);

export type JiraCommand = { group: string; verb: string; words: string[] };

// The group and verb of a jira command, past its options, with `issues` read as `issue`.
export const jiraCommand = (words: string[]): JiraCommand => {
  const plain: string[] = [];

  for (let at = 1; at < words.length && plain.length < 2; at += 1) {
    const word = words[at]!;

    if (JIRA_VALUES.has(word)) at += 1;
    else if (!word.startsWith('-')) plain.push(word);
  }

  const [group = '', verb = ''] = plain;

  return { group: group.replace(/s$/, ''), verb, words };
};

// Help, asked for or shown for a group alone, runs nothing. A `--help` right after another option
// could be that option's value, like a comment's body, so it doesn't count.
export const jiraHelp = ({ group, verb, words }: JiraCommand) =>
  (!verb && Object.hasOwn(JIRA_READS, group)) ||
  words.some((word, at) => ['--help', '-h'].includes(word) && !words[at - 1]?.startsWith('-'));

// Issues, epics and sprints change unless read; everything else, like `jira board list`, only reads.
const jiraChanges = (command: JiraCommand) =>
  Object.hasOwn(JIRA_READS, command.group) &&
  !JIRA_READS[command.group]?.includes(command.verb) &&
  !jiraHelp(command);

export const jiraWrites = (script: string) =>
  invocations(script, 'jira').map(jiraCommand).filter(jiraChanges);

// gh stack's commands that push the stack's branches.
const STACK_PUSHES = new Set(['push', 'submit', 'sync']);

/**
 * Any `git push`, or a `gh stack` push, for a conversation whose fix waits on the owner's review.
 * A script the guard can't read could push.
 */
export const pushesCode = (script: string) =>
  unreadable(script) !== undefined ||
  invocations(script, 'git').some((words) => gitCommand(words).subcommand === 'push') ||
  invocations(script, 'gh').some(
    ([, group, verb]) => group === 'stack' && STACK_PUSHES.has(verb ?? ''),
  );

// A GraphQL request whose body comes from a file or input: gh's `--input` and a typed field like
// `-F query=@file`, and a plain HTTP client's `@file` bodies and uploads.
export const graphqlUnread = (script: string) =>
  invocations(script, 'gh').some(([, ...args]) => {
    const words = plainWords(args, GH_VALUES);

    return (
      words[0] === 'api' &&
      words.some((word) => /(?:^|\/)graphql$/.test(word)) &&
      (has(args, '--input') ||
        optionValues(args, '-F', '--field').some((value) => /^query=@/.test(value)))
    );
  }) ||
  [...invocations(script, 'curl'), ...invocations(script, 'wget')].some(
    ([, ...args]) =>
      args.some((arg) => /graphql/i.test(arg)) &&
      args.some(
        (arg) =>
          arg.includes('@') || ['-T', '--upload-file', '--post-file', '--body-file'].includes(arg),
      ),
  );

// A push the script points at another repository or git through the environment, like `GIT_DIR`.
export const pushLocated = (script: string) =>
  !invocations(script, 'git').some((words) => gitCommand(words).subcommand === 'push') ||
  !commands(script).some((words) => words.some((word) => GIT_LOCATION.test(word)));
