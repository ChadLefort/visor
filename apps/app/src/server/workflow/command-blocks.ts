import { DEFAULT_BRANCHES } from '@visor/shared/git/default-branch';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';
import {
  JIRA_ASK,
  jiraMoveRestriction,
  jiraWaitRestriction,
  WORKFLOW_RESTRICTIONS,
} from '@visor/shared/workflow/workflow-policy';

import { PUSH_HOOKS } from '~/server/workspaces/git-policy';

import {
  API_DEPLOYS,
  API_MERGES,
  apiCalls,
  ghSubcommands,
  graphqlUnread,
  jiraWrites,
  pushLocated,
  pushRefspecs,
  pushTarget,
  pushWords,
  rerunTargets,
  scriptPushes,
  unreadable,
  visorDeploys,
} from './command-analysis';
import type { JiraCommand } from './command-analysis';
import { ghRunEvent, gitCheckedOut, gitDefaultBranch } from './command-lookups';
import type { CheckedOutBranch, RemoteDefaultBranch, RunEvent } from './command-lookups';
import { has, hasShort, plainWords } from './command-options';
import { gitCommand, PUSH_GIT_OPTIONS } from './git-command';
import { readsOnly } from './read-only-commands';
import { invocations, parsed } from './shell-execution';

const DEFAULT_PUSH = WORKFLOW_RESTRICTIONS.defaultPush;

const HOOK_KEPT =
  "Pushes from the worktree go through Visor's pre-push hook, which keeps the default branch safe, so it stays as it is: no --no-verify, no other hooks path and no changes to its files or the worktree's config.";

const PUSH_UNKNOWN =
  "Visor couldn't read which branch is checked out, so that push could send the default branch. Name the branch to push, like `git push origin <branch>`.";

const PUSH_DIRECTORY_UNKNOWN =
  "Visor couldn't read which directory that push runs in, so it can't tell which branch it sends. Move with a plain `cd`, or use `git -C`.";

const PUSH_LOCATION =
  'Push from the worktree with plain git options: -c, --git-dir, --work-tree, GIT_DIR and the like change what a push sends in ways Visor can’t follow.';

// `:` and `+:` push every branch both sides have, main included.
const MATCHING = new Set([':', '+:']);

const pushProblem = (words: string[]) => {
  const { subcommand, args, options } = gitCommand(words);

  if (subcommand !== 'push') return undefined;

  if (
    has(args, '--all', '--mirror', '--branches') ||
    pushRefspecs(args).some((spec) => MATCHING.has(spec)) ||
    pushWords(args).some((word) => DEFAULT_BRANCHES.has(pushTarget(word)))
  ) {
    return DEFAULT_PUSH;
  }

  if (
    has(args, '--force') ||
    hasShort(args, 'f') ||
    pushRefspecs(args).some((spec) => spec.startsWith('+'))
  ) {
    return 'Use --force-with-lease instead of a plain force push.';
  }

  if (has(args, '--no-verify')) return HOOK_KEPT;

  const located = options.every(
    (option, at) => PUSH_GIT_OPTIONS.has(option) || options[at - 1] === '-C',
  );

  return located ? undefined : PUSH_LOCATION;
};

const DEPLOYS = WORKFLOW_RESTRICTIONS.deploy;

const MERGES = WORKFLOW_RESTRICTIONS.merge;

// Re-running a deploy sends it again, so a re-run goes ahead only once GitHub says what started it.
const RERUN_DEPLOY =
  'That run is a deploy, which agents never re-run. The owner deploys from the Deploy tab.';

const RERUN_UNKNOWN =
  "Visor couldn't check whether that run is a deploy, so it wasn't re-run. Try again, or ask the owner to re-run it from the pull request's Checks.";

// Deploys start by hand or from another service; CI starts from pushes and pull requests.
const DEPLOY_EVENTS = new Set(['workflow_dispatch', 'repository_dispatch']);

const apiProblem = (script: string) =>
  apiCalls(script).some((call) => API_DEPLOYS.test(call)) ? DEPLOYS : undefined;

/**
 * Agents re-run CI, like a flaky check, but never a deploy: each run the command re-runs is looked
 * up first, and one GitHub can't vouch for isn't re-run.
 */
export const rerunBlock = async (
  script: string,
  cwd: string | undefined,
  { runEvent = ghRunEvent }: { runEvent?: RunEvent } = {},
) => {
  for (const target of rerunTargets(script)) {
    if (target.unknown || !/^\d+$/.test(target.run ?? target.job ?? '')) return RERUN_UNKNOWN;

    const event = await runEvent(target, cwd);

    if (!event) return RERUN_UNKNOWN;

    if (DEPLOY_EVENTS.has(event)) return RERUN_DEPLOY;
  }

  return undefined;
};

/**
 * A push that names no branch, or only HEAD, sends the one checked out, so that branch is looked
 * up first, and a push whose branch can't be read doesn't go.
 */
export const pushBlock = async (
  script: string,
  cwd: string | undefined,
  {
    checkedOut = gitCheckedOut,
    defaultBranch = gitDefaultBranch,
  }: { checkedOut?: CheckedOutBranch; defaultBranch?: RemoteDefaultBranch } = {},
) => {
  for (const push of scriptPushes(script, cwd ?? process.cwd())) {
    if (push.dir === undefined) return PUSH_DIRECTORY_UNKNOWN;

    const branch = push.checkedOut ? await checkedOut(push.dir) : undefined;

    if (push.checkedOut && !branch) return PUSH_UNKNOWN;

    if (branch && DEFAULT_BRANCHES.has(branch)) return DEFAULT_PUSH;

    // A repository's default can have any name, like `develop`.
    const remote = await defaultBranch(push.dir);

    if (remote && (branch === remote || push.targets.includes(remote))) return DEFAULT_PUSH;
  }

  return undefined;
};

const deployProblem = (script: string) => {
  if (visorDeploys(script)) return DEPLOYS;

  if (ghSubcommands(script).includes('workflow run')) return DEPLOYS;

  return apiProblem(script);
};

// The pr-description skill's handoff: move the ticket on once the PR is up, without a comment, since
// the owner doesn't want Visor writing on tickets. jira-cli also spells move as transition and mv.
const JIRA_HANDOFF = new Set(['move', 'transition', 'mv']);

const COMPUTER_USE =
  'Computer use, through agent-desktop, stays in chats. Tickets and tasks leave the Mac alone.';

const unreadableBlock = (problem: string) =>
  `That command uses ${problem}, which Visor can't check, so it wasn't run. Spell the command and its arguments out in full, or loop over plain words with \`for\`.`;

// jira-cli's move also assigns (`-a`), resolves (`-R`) and comments, so past the key and the status
// only `--web`, which opens the ticket in a browser, goes along. A workflow that names the statuses
// tickets move to allows only those, so the status has to be spelled out: `jira issue move KEY STATUS`.
const handoff = ({ group, verb, words }: JiraCommand, { jira }: WorkflowConfig) => {
  if (
    group !== 'issue' ||
    !JIRA_HANDOFF.has(verb) ||
    words.some((word) => word.startsWith('-') && word !== '--web')
  ) {
    return false;
  }

  const status = words.filter((word) => !word.startsWith('-'))[4]?.toLowerCase();

  return !jira.moveTo.length || jira.moveTo.some((allowed) => allowed.toLowerCase() === status);
};

const ALIASES = 'Agents don’t define git or gh aliases. Spell the command out instead.';

const CONFIG_GUARDED =
  'That git setting changes where a push goes, so Visor leaves it as it is. Name the branch in the push instead.';

const GRAPHQL_UNREAD =
  'Visor can’t check a GraphQL operation read from a file or input, so it wasn’t sent. Pass the query inline, like `-f query=…`.';

const CONFIG_VALUES = new Set(['-f', '--file', '--blob', '-t', '--type', '--default', '--comment']);

// Keys that change where a push goes: push.default, a remote's push refspecs and a branch's
// upstream, which `git push` with no refspec follows.
const PUSH_CONFIG =
  /^(?:push\.|remote\.pushdefault$|remote\..+\.(?:push|pushurl|mirror)$|branch\..+\.(?:merge|remote|pushremote)$)/i;

const gitConfigProblem = (words: string[]) => {
  const { subcommand, args } = gitCommand(words);

  if (subcommand !== 'config') return undefined;

  const keys = plainWords(args, CONFIG_VALUES);

  if (
    has(args, '--get', '--get-all', '--get-regexp', '--list') ||
    ['get', 'list'].includes(keys[0] ?? '')
  ) {
    return undefined;
  }

  if (keys.some((key) => /^alias\./i.test(key))) return ALIASES;

  if (
    has(args, '--edit', '--rename-section', '--remove-section') ||
    args.includes('-e') ||
    CONFIG_EDITS.has(keys[0] ?? '') ||
    keys.some((key) => HOOK_CONFIG.test(key))
  ) {
    return HOOK_KEPT;
  }

  return keys.some((key) => PUSH_CONFIG.test(key)) ? CONFIG_GUARDED : undefined;
};

// Settings that decide which hooks run: the hooks path, the worktree config holding Visor's, and
// files included from elsewhere. An edit in an editor, or a whole section, can't be checked.
const HOOK_CONFIG = /^(?:core\.hookspath$|extensions\.|include\.|includeif\.)/i;

const CONFIG_EDITS = new Set(['edit', 'rename-section', 'remove-section']);

const HOOK_FILES = new RegExp(`${PUSH_HOOKS}|config\\.worktree`);

const hookProblem = (script: string) => {
  const hooksPath = invocations(script, 'git').some(([, ...args]) =>
    gitCommand(['git', ...args]).options.some((option) =>
      /^(?:--config-env=)?core\.hookspath=/i.test(option),
    ),
  );

  const touched = parsed(script).some(
    (command) =>
      command.targets.some((target) => HOOK_FILES.test(target)) ||
      (!readsOnly(command) && command.words.some((word) => HOOK_FILES.test(word))),
  );

  return hooksPath || touched ? HOOK_KEPT : undefined;
};

export const forbiddenCommand = (
  script: string,
  jiraWritable: boolean,
  workflow: WorkflowConfig,
) => {
  // Every rule below reads the script's commands, so one it can't read could break any of them.
  const problem = unreadable(script);

  if (problem) return unreadableBlock(problem);

  // There's one desktop, and work runs side by side in worktrees, so driving its apps stays in chats.
  if (invocations(script, 'agent-desktop').length) return COMPUTER_USE;

  if (
    apiCalls(script).some((call) => API_MERGES.test(call)) ||
    ghSubcommands(script).some((command) => command === 'pr merge' || command === 'stack merge')
  ) {
    return MERGES;
  }

  const deploy = deployProblem(script);

  if (deploy) return deploy;

  if (
    ghSubcommands(script).some((command) => command === 'alias set' || command === 'alias import')
  ) {
    return ALIASES;
  }

  if (graphqlUnread(script)) return GRAPHQL_UNREAD;

  const hook = hookProblem(script);

  if (hook) return hook;

  const git = invocations(script, 'git');
  const push = git.map(gitConfigProblem).find(Boolean) ?? git.map(pushProblem).find(Boolean);

  if (push) return push;

  if (!pushLocated(script)) return PUSH_LOCATION;

  const writes = jiraWrites(script);

  if (!writes.length) return undefined;

  if (!jiraWritable) return `${jiraWaitRestriction(workflow)} ${JIRA_ASK}`;

  return writes.every((write) => handoff(write, workflow))
    ? undefined
    : `${jiraMoveRestriction(workflow)} ${JIRA_ASK}`;
};
