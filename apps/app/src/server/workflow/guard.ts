import { defineExtension, hook, type ToolHookCall, ToolTask } from '@earendil-works/pi-durable';
import { TOOL_NAMES, toolInfo } from '@visor/shared/tool-catalog';
import {
  hasStages,
  isChat,
  needsOwnerDecision,
  supportsRepository,
  type Ticket,
} from '@visor/shared/types';
import type { WorkflowConfig } from '@visor/shared/workflow-config';
import {
  jiraHandoff,
  jiraMoveRestriction,
  jiraWaitRestriction,
  pushHoldRefusal,
  stageRefusal,
  WORKFLOW_RESTRICTIONS,
} from '@visor/shared/workflow-policy';

import { councilMemberRule, type MemberRule, ownWorktree } from '@/server/council/access';
import { DEFAULT_BRANCHES, PUSH_HOOKS } from '@/server/workspaces/git-policy';

import {
  API_DEPLOYS,
  API_MERGES,
  apiCalls,
  ghSubcommands,
  graphqlUnread,
  type JiraCommand,
  jiraWrites,
  pushesCode,
  pushLocated,
  pushRefspecs,
  pushTarget,
  pushWords,
  rerunTargets,
  scriptPushes,
  unreadable,
  visorDeploys,
} from './command-analysis';
import {
  type CheckedOutBranch,
  ghRunEvent,
  gitCheckedOut,
  gitDefaultBranch,
  type RemoteDefaultBranch,
  type RunEvent,
} from './command-lookups';
import { has, hasShort, plainWords } from './command-options';
import { readOwnedItem } from './documents';
import { gitCommand, PUSH_GIT_OPTIONS } from './git-command';
import { itemWorkflow } from './item-workflow';
import { readOnlyRefusal, readsOnly } from './read-only-commands';
import { invocations, parsed } from './shell-execution';
import type { ReadWorkflows } from './transitions';

const DEFAULT_PUSH = WORKFLOW_RESTRICTIONS.defaultPush;

const HOOK_KEPT =
  "Pushes from the worktree go through Visor's pre-push hook, which keeps the default branch safe, so it stays as it is: no --no-verify, no other hooks path and no changes to its files or the worktree's config.";

const PUSH_UNKNOWN =
  "Visor couldn't read which branch is checked out, so that push could send the default branch. Name the branch to push, like `git push origin <branch>`.";

const PUSH_FOLDER_UNKNOWN =
  "Visor couldn't read which folder that push runs in, so it can't tell which branch it sends. Move with a plain `cd`, or use `git -C`.";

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
  )
    return DEFAULT_PUSH;

  if (
    has(args, '--force') ||
    hasShort(args, 'f') ||
    pushRefspecs(args).some((spec) => spec.startsWith('+'))
  )
    return 'Use --force-with-lease instead of a plain force push.';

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
export const rerunBlock = async (script: string, runEvent: RunEvent = ghRunEvent, cwd?: string) => {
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
  checkedOut: CheckedOutBranch = gitCheckedOut,
  cwd?: string,
  defaultBranch: RemoteDefaultBranch = gitDefaultBranch,
) => {
  for (const push of scriptPushes(script, cwd ?? process.cwd())) {
    if (push.dir === undefined) return PUSH_FOLDER_UNKNOWN;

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
const JIRA_HANDOFF = ['move', 'transition', 'mv'];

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
    !JIRA_HANDOFF.includes(verb) ||
    words.some((word) => word.startsWith('-') && word !== '--web')
  )
    return false;

  const status = words.filter((word) => !word.startsWith('-'))[4]?.toLowerCase();

  return !jira.moveTo.length || jira.moveTo.some((allowed) => allowed.toLowerCase() === status);
};

const ALIASES = 'Agents don’t define git or gh aliases. Spell the command out instead.';

const CONFIG_GUARDED =
  'That git setting changes where a push goes, so Visor leaves it as it is. Name the branch in the push instead.';

const GRAPHQL_UNREAD =
  'Visor can’t check a GraphQL operation read from a file or input, so it wasn’t sent. Pass the query inline, like `-f query=…`.';

// git config's options that take a value, before its key.
const CONFIG_VALUES = new Set(['-f', '--file', '--blob', '-t', '--type', '--default', '--comment']);

// Keys that change where a push goes: push.default, a remote's push refspecs and a branch's
// upstream, which `git push` with no refspec follows.
const PUSH_CONFIG =
  /^(?:push\.|remote\.pushdefault$|remote\..+\.(?:push|pushurl|mirror)$|branch\..+\.(?:merge|remote|pushremote)$)/i;

const gitConfigProblem = (words: string[]) => {
  const { subcommand, args } = gitCommand(words);

  if (subcommand !== 'config') return undefined;

  const keys = plainWords(args, CONFIG_VALUES);

  // Reading a setting changes nothing.
  if (
    has(args, '--get', '--get-all', '--get-regexp', '--list') ||
    ['get', 'list'].includes(keys[0] ?? '')
  )
    return undefined;

  if (keys.some((key) => /^alias\./i.test(key))) return ALIASES;

  if (
    has(args, '--edit', '--rename-section', '--remove-section') ||
    args.includes('-e') ||
    CONFIG_EDITS.has(keys[0] ?? '') ||
    keys.some((key) => HOOK_CONFIG.test(key))
  )
    return HOOK_KEPT;

  return keys.some((key) => PUSH_CONFIG.test(key)) ? CONFIG_GUARDED : undefined;
};

// Settings that decide which hooks run: the hooks path, the worktree config holding Visor's, and
// files included from elsewhere. An edit in an editor, or a whole section, can't be checked.
const HOOK_CONFIG = /^(?:core\.hookspath$|extensions\.|include\.|includeif\.)/i;

const CONFIG_EDITS = new Set(['edit', 'rename-section', 'remove-section']);

// Visor's hook folder and the worktree config pointing at it, named by a command that changes files.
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
  )
    return MERGES;

  const deploy = deployProblem(script);

  if (deploy) return deploy;

  if (
    ghSubcommands(script).some((command) => command === 'alias set' || command === 'alias import')
  )
    return ALIASES;

  if (graphqlUnread(script)) return GRAPHQL_UNREAD;

  const hook = hookProblem(script);

  if (hook) return hook;

  const git = invocations(script, 'git');
  const push = git.map(gitConfigProblem).find(Boolean) ?? git.map(pushProblem).find(Boolean);

  if (push) return push;

  if (!pushLocated(script)) return PUSH_LOCATION;

  const writes = jiraWrites(script);

  if (!writes.length) return undefined;

  if (!jiraWritable) return jiraWaitRestriction(workflow);

  return writes.every((write) => handoff(write, workflow))
    ? undefined
    : jiraMoveRestriction(workflow);
};

// Where a call's commands run: a council worker's own worktree, else the conversation's.
const workingFolder = (council: MemberRule, workspace: string | undefined) =>
  ownWorktree(council) ?? workspace;

const lookedUpBlock = async (command: string, cwd?: string) =>
  (await rerunBlock(command, undefined, cwd)) ?? (await pushBlock(command, undefined, cwd));

export const SANDBOXED_TABS =
  'Sandboxed runs cannot access connected user tabs, including inspection.';

/** Whether the item's edits stay in its worktree: every staged item, and a chat once it's guarded. */
export const keepsToWorktree = (item: Pick<Ticket, 'kind'> & { guarded?: boolean }) =>
  hasStages(item) || (isChat(item) && item.guarded === true);

// A subagent has no prepare_workspace, so it hands that to the conversation that delegated to it.
const worktreeBlock = (workspace: string | undefined, subagent: boolean): string | undefined => {
  if (workspace) return undefined;

  return subagent
    ? 'Edits happen in the worktree, which isn’t prepared yet, and only the primary prepares it. Stop here and say in your answer that the work needs a prepared worktree.'
    : 'Call prepare_workspace first; edits happen in the worktree.';
};

const toolEffect = (call: ToolHookCall) => {
  const info = toolInfo(call.name);
  const connectedTab = info?.connectedTab === true;

  const command =
    info?.role === 'command' && typeof call.arguments.command === 'string'
      ? call.arguments.command
      : undefined;

  const editing =
    info?.role === 'write' ||
    info?.role === 'edit' ||
    (call.name === TOOL_NAMES.screen_screenshot && call.arguments.path !== undefined);

  // Which command, if any, made a read-only check count the call as a change, and why.
  const refused = command === undefined ? undefined : readOnlyRefusal(command);

  const mutating = editing || refused !== undefined || (connectedTab && !info?.readOnly);

  return { command, connectedTab, mutating, refused };
};

// A refusal that a command made, with the sentence naming that command.
const explained = (block: string, refused: string | undefined) =>
  refused ? `${block} ${refused}` : block;

// Why a stage task can't change files now: its stage waits on the owner, it has no repository, or
// its stage doesn't allow changes.
const stageMutationBlock = (
  item: Pick<Ticket, 'kind' | 'stage' | 'status' | 'lane'>,
  workflow: WorkflowConfig,
  refused: string | undefined,
) => {
  // A pause holds even for a script that carries on after its stage_report.
  if (needsOwnerDecision(item))
    return explained(
      `The ${item.stage} stage is waiting for the owner. Stop here until they answer.`,
      refused,
    );

  if (!supportsRepository(item))
    return explained('This task has no repository, so it is read-only.', refused);

  const stageBlock = stageRefusal(item, 'mutate', workflow);

  return stageBlock && explained(stageBlock, refused);
};

export const createGuardExtension = (readWorkflows: ReadWorkflows) =>
  defineExtension({
    name: 'durable.guard',
    hooks: [
      hook(ToolTask, {
        beforeTool: async (call, api, context) => {
          const { owner, item } = await readOwnedItem(api, api.conversationId, context);
          const { command, connectedTab, mutating, refused } = toolEffect(call);
          const subagent = owner !== api.conversationId;

          const outside = (workspace: string | undefined) => {
            const block = worktreeBlock(workspace, subagent);

            return block && explained(block, refused);
          };

          if (connectedTab && item?.sandboxed) return { block: SANDBOXED_TABS };

          // A council's members keep to what their council lets them change, whatever the stage.
          const council =
            subagent && mutating
              ? await councilMemberRule(api, owner, api.conversationId, context)
              : undefined;

          if (council && 'block' in council) return { block: explained(council.block, refused) };

          // Feedback the heartbeat handed over holds pushes until the owner replies, chats included.
          const heldPush = pushHoldRefusal(item, 'push');

          if (heldPush && command && pushesCode(command)) return { block: heldPush };

          if (!item) return undefined;

          // A ticket's chats keep its hard rules and write to its Jira ticket once linked.
          const chat = isChat(item);

          if (!keepsToWorktree(item)) return undefined;

          const workflow = itemWorkflow(await readWorkflows(), item);

          const forbidden =
            command &&
            (forbiddenCommand(
              command,
              chat ? Boolean(item.linkedTicket) : jiraHandoff(item, workflow),
              workflow,
            ) ||
              (await lookedUpBlock(command, workingFolder(council, item.workspace))));

          if (chat) {
            const block = forbidden || (mutating && outside(item.workspace)) || undefined;

            return block ? { block } : undefined;
          }

          if (forbidden) return { block: forbidden };

          // A council's worker keeps the rules above, while its own worktree, which its council was
          // let start for, isn't held by the stage.
          if (!mutating || council) return undefined;

          const block = stageMutationBlock(item, workflow, refused) || outside(item.workspace);

          return block ? { block } : undefined;
        },
      }),
    ],
  });
