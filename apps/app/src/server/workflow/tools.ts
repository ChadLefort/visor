import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { configure, defineTool } from '@earendil-works/pi-durable';
import type { ConversationId, ToolExecutionApi, Tx } from '@earendil-works/pi-durable';
import { arr, bool, obj, opt, str } from '@earendil-works/pi-schema';
import { BRANCH_NAME, PULL_REQUEST_IN_TEXT } from '@visor/shared/github/github';
import { JIRA_KEY } from '@visor/shared/jira/jira-panel';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';
import { hasStages, isChat } from '@visor/shared/types';
import type { WorkspaceRuntime } from '@visor/shared/types';
import {
  MANAGED_RESTART_GUIDANCE,
  STAGE_ID,
  STAGE_ID_LIMIT,
  STAGE_LIMIT,
} from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';
import { stageRefusal } from '@visor/shared/workflow/workflow-policy';

import { cliExecutable } from '~/server/cli/executable';
import { councilWait } from '~/server/council/coordinator';
import { ticketProjects } from '~/server/jira/ticket-projects';
import { splitWait, withSplitNote } from '~/server/orchestration/stages';
import type { ReadSettings } from '~/server/settings/repository';
import { textOutput } from '~/server/tools/text-output';
import type { Workspaces } from '~/server/workspaces/managed';

import { clearCompletedTodos, openTodosReminder } from './checklist';
import {
  ItemDoc,
  readOwnedItem,
  readOwner,
  requireItem,
  TodosDoc,
  WorkspaceDoc,
} from './documents';
import type { StoredItem } from './documents';
import type { Engine } from './engine';
import { itemWorkflow } from './item-workflow';
import { relinkTickets } from './linked-tickets';
import { askableCommand } from './owner-command';
import { PRIMARY_ONLY, refuseSubagent } from './primary-only';
import { switchPull } from './pulls';
import { backgroundAgentsWorking, clearFinishedAgents } from './subagents/documents';
import { recordStageReport } from './transitions';
import type { ReadWorkflows, StageMove } from './transitions';

const text = (maxLength: number) => str({ minLength: 1, maxLength });

export const stageId = str({ minLength: 1, maxLength: STAGE_ID_LIMIT, pattern: STAGE_ID.source });

/**
 * Why the work can't leave its stage yet: a council of it still works or waits, or, for a report,
 * the split the stage waits on. Going back doesn't wait for the split, as Settings lets a split
 * stage go back.
 */
export const stageWait = async (
  tx: Tx,
  id: ConversationId,
  item: StoredItem,
  workflow: WorkflowConfig,
  leaving: 'report' | 'back',
) =>
  (leaving === 'report' ? await splitWait(tx, id, item, workflow) : undefined) ??
  (await councilWait(tx, id));

export const createStageReportTool = (readWorkflows: ReadWorkflows, engine: () => Engine) =>
  defineTool({
    ...toolRegistration('stage_report'),
    description:
      'Finish the current stage. Use outcome "completed" when its work is done, or "blocked" with the blockers you need the owner to resolve. When the first stage finishes, list in skipStages the ids of stages its instructions say the work may leave out and that it doesn\'t need. Set noChangeNeeded at any stage, before a pull request is linked, when the ticket turns out to need no code change: the work completes and the later stages show as not needed. Set split only when its instructions offer it.',
    parameters: obj({
      stage: stageId,
      outcome: StringEnum(['completed', 'blocked'] as const),
      summary: text(6000),
      blockers: opt(arr(text(2000), { maxItems: 20 })),
      skipStages: opt(arr(stageId, { maxItems: STAGE_LIMIT })),
      noChangeNeeded: opt(bool()),
      split: opt(bool()),
    }),
    replay: 'safe',
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'stage_report', context);

      const workflowOf = await readWorkflows();

      const { reply, ends, began } = await api.commit(async (tx): Promise<StageMove> => {
        const item = await requireItem(tx, api.conversationId);
        const workflow = itemWorkflow(workflowOf, item);

        const waits = await stageWait(tx, api.conversationId, item, workflow, 'report');

        if (waits) return { reply: waits, ends: false };

        const working = await backgroundAgentsWorking(tx, api.conversationId);

        if (working.length) {
          return {
            reply: `Not recorded yet: ${working.join(', ')} ${working.length === 1 ? 'is' : 'are'} still working in the background. End your turn to wait; each report arrives as a message. Then report the stage.`,
            ends: false,
          };
        }

        const reminder =
          args.outcome === 'completed'
            ? await openTodosReminder(tx, api.conversationId, item)
            : undefined;

        if (reminder) return { reply: reminder, ends: false };

        return withSplitNote(
          tx,
          api.conversationId,
          item,
          workflow,
          recordStageReport(item, args, workflow),
        );
      }, context);

      const text = began ? await engine().beginStage(api.conversationId, began, reply) : reply;

      return {
        output: [{ type: 'text' as const, text }],
        ...(ends ? { control: { terminate: true as const } } : {}),
      };
    },
  });

type LinkInput = {
  kind: 'ticket' | 'pull_request' | 'url' | 'container';
  target: string;
  title?: string;
  remove?: boolean;
};

const updateResourceLink = (item: StoredItem, args: LinkInput & { kind: 'url' | 'container' }) => {
  const { kind, target, title, remove } = args;

  if (kind === 'url') {
    const url = URL.parse(target);

    if (!url || !['http:', 'https:'].includes(url.protocol)) {
      throw new Error('Give an http(s) URL.');
    }
  } else if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(target)) {
    throw new Error('Give a Docker container or Compose project name.');
  }

  const links = (item.links ?? []).filter((link) => link.kind !== kind || link.target !== target);

  if (!remove) links.push({ kind, target, ...(title ? { title } : {}) });

  item.links = links.slice(-12);

  return `${remove ? 'Removed' : 'Linked'} ${target}.`;
};

const updateLink = (item: StoredItem, args: LinkInput) => {
  const { kind, target, title, remove } = args;

  if (remove && (kind === 'ticket' || kind === 'pull_request')) {
    throw new Error('Only URL and container links can be removed with this tool.');
  }

  if (kind === 'ticket') {
    if (!JIRA_KEY.test(target) || target.length > 40) throw new Error('Give a Jira ticket key.');

    relinkTickets(item, { linkedTickets: [{ key: target, ...(title ? { summary: title } : {}) }] });

    return `Linked ${target}.`;
  }

  if (kind === 'pull_request') {
    const match = target.match(PULL_REQUEST_IN_TEXT);

    if (!match) throw new Error('Give a github.com pull request URL.');

    switchPull(item, { number: Number(match[3]), url: match[0] });

    return `Linked pull request #${match[3]}.`;
  }

  return updateResourceLink(item, { kind, target, title, remove });
};

export const linkTool = defineTool({
  ...toolRegistration('link'),
  description:
    'Link a Jira ticket, GitHub pull request, http(s) URL or Docker container/Compose project to this item. Ticket adds to the linked tickets, and the first one linked stays the primary; pull_request selects the current PR and keeps earlier PRs. Optional title labels a link or supplies the ticket summary. URL and container links keep the newest 12; linking again updates the title. Use remove only for URL or container links. Managed services and containers appear automatically.',
  parameters: obj({
    kind: StringEnum(['ticket', 'pull_request', 'url', 'container'] as const),
    target: text(2048),
    title: opt(text(300)),
    remove: opt(bool()),
  }),
  replay: 'safe',
  execute: async (args, api, context) => {
    const owner = await readOwner(api, api.conversationId, context);

    const reply = await api.commit(async (tx) => {
      const item = await requireItem(tx, owner);
      const result = updateLink(item, args);

      item.updatedAt = new Date().toISOString();

      return result;
    }, context);

    return textOutput(reply);
  },
});

export const askQuestionTool = defineTool({
  ...toolRegistration('ask_question'),
  description:
    'Ask the owner one question with a few short answers to pick from, then stop and wait. Their answer arrives as the next message. They can always type their own answer, so leave out an "Other" option. Use it when a choice is theirs to make; keep blockers for `stage_report`. To ask permission for a Jira change Visor refused, pass the exact command as `command`, with --no-input so jira never stops to prompt, and leave out options: the owner sees it with Allow and Decline, and if they allow it Visor runs it once and tells you what it printed. Never run it yourself.',
  parameters: obj({
    question: text(1000),
    options: opt(
      arr(obj({ label: text(120), description: opt(text(300)) }), {
        minItems: 2,
        maxItems: 6,
      }),
    ),
    command: opt(text(4000)),
  }),
  replay: 'safe',
  execute: async (args, api, context) => {
    await refuseSubagent(api, api.conversationId, 'ask_question', context);

    if (args.command !== undefined) {
      if (args.options) throw new Error('Leave out options when you pass a command.');

      askableCommand(args.command);
    } else {
      const options = args.options ?? [];
      const labels = new Set(options.map((option) => option.label.trim().toLowerCase()));

      if (options.length < 2) throw new Error('Give at least two options, or a command.');

      if (labels.size !== options.length) throw new Error('Give each option a different label.');
    }

    await api.commit(async (tx) => {
      const item = await requireItem(tx, api.conversationId);

      if (args.command === undefined) delete item.permission;
      else item.permission = { command: args.command };
    }, context);

    return {
      output: [
        { type: 'text', text: 'Asked the owner. Stop here; their answer is the next message.' },
      ],
      control: { terminate: true },
    };
  },
});

export const tidyUpTool = defineTool({
  ...toolRegistration('tidy_up'),
  description:
    "Clear finished work from the panels above the conversation: completed checklist items, the owner's included, and subagents that are done and whose reports you've read. Pending items and running subagents stay, and subagents' conversations and reports stay in the history. Use it when those panels have filled with old work, like after a stage or between parts of a stack.",
  parameters: obj({
    checklist: opt(bool({ description: 'Clear completed checklist items. Default true.' })),
    agents: opt(bool({ description: 'Clear finished subagents. Default true.' })),
  }),
  replay: 'safe',
  execute: async (args, api, context) => {
    const owner = await readOwner(api, api.conversationId, context);

    if (owner !== api.conversationId) throw new Error(PRIMARY_ONLY.tidy_up);

    const cleared = await api.commit(async (tx) => {
      let todos = 0;

      if (args.checklist !== false) {
        todos = clearCompletedTodos(await tx.doc(TodosDoc, owner));
      }

      const agents = args.agents === false ? 0 : await clearFinishedAgents(tx, owner);

      return { todos, agents };
    }, context);

    return {
      output: [
        {
          type: 'text',
          text: `Cleared ${countText(cleared.todos, 'completed checklist item')} and ${countText(cleared.agents, 'finished subagent')}.`,
        },
      ],
    };
  },
});

// Preparing a workspace runs the managed CLI, the repository's Git hooks and its installs on the
// host, outside the sandbox, so a sandboxed chat can't reach either tool.
const refuseSandboxed = (item: { sandboxed?: boolean }) => {
  if (item.sandboxed) {
    throw new Error("A sandboxed chat can't prepare a workspace or its services.");
  }
};

const listServicesTool = (workspaces: () => Workspaces) =>
  defineTool({
    ...toolRegistration('list_services'),
    description:
      'List the local dev services this repository can run in a worktree, with their dependencies.',
    parameters: obj({}),
    replay: 'safe',
    execute: async (_args, api, context) => {
      const { item } = await readOwnedItem(api, api.conversationId, context);

      if (!item?.sourceRepo) throw new Error('This ticket has no repository.');

      refuseSandboxed(item);

      if (item.plainFolder) {
        throw new Error("This chat's directory isn't a git repository, so it has no worktrees.");
      }

      const services = await workspaces().listServices(item.sourceRepo, context);

      return textOutput(JSON.stringify(services, null, 2));
    },
  });

const workspaceReport = (
  prepared: Awaited<ReturnType<Workspaces['prepare']>>,
  executable: string,
) => {
  const services = prepared.services.length
    ? [
        'Dev servers running (use these URLs, not the default ports):',
        ...prepared.services.map(
          (service) =>
            `- ${service.service}: ${service.origin}${service.local ? ` (also ${service.local})` : ''}`,
        ),
        'Their env files and logs (`managed-<service>.log` in `git rev-parse --absolute-git-dir`) are already set up.',
      ]
    : ['No dev servers are running.'];

  return [
    `Worktree ready at ${prepared.workspace} on branch ${prepared.branch}.`,
    ...(prepared.mode === 'container'
      ? [
          'Shell commands run in the dev container. Use relative paths and run git, gh, jira and the managed commands below in separate shell calls on the host, in code mode too.',
        ]
      : []),
    ...services,
    `Host CLI path (checkout-built or bundled, not PATH; shown as JSON, not shell syntax): ${JSON.stringify(executable)}`,
    "Manage only this workspace's managed services. Never kill arbitrary ports or touch another workspace's services unless the owner asks you to. Call `prepare_workspace` once for setup; calling it again can stop and start services and reassign their ports.",
    ...(prepared.mode === 'container'
      ? [
          `Run this executable with \`managed status\`, \`managed start\` or \`managed stop\` in a shell call of its own, in code mode too, and Visor runs it on the host. JSON stdin: ${JSON.stringify({ workspace: prepared.workspace })}. \`managed restart\` does not support containers; stop, then start.`,
        ]
      : [
          `Use this executable without asking again, with arguments \`managed status\`, \`managed start\`, \`managed stop\` or \`managed restart\`. JSON stdin: ${JSON.stringify({ workspace: prepared.workspace })}. Start also needs \`services\` IDs from \`list_services\`.`,
          'Restart preserves the managed environment, recorded ports and URLs; stop/start may assign new ports. Omit `services` to restart all recorded services, or include only the recorded IDs to restart. Restart never starts/restarts unselected dependencies or recreates/restarts the global `visor-managed-proxy`.',
          MANAGED_RESTART_GUIDANCE,
        ]),
    'Ordinary `visor api dev` does not automatically load `.env.worktree.local`; use managed recovery.',
    ...prepared.notes,
    'Your working directory is now the worktree.',
  ].join('\n');
};

// The owner asked for a runtime in words rather than in the app; it's theirs until a worktree exists.
const chooseRuntime = (api: ToolExecutionApi, runtime: WorkspaceRuntime, context: Context) =>
  api.commit(async (tx) => {
    const item = await requireItem(tx, api.conversationId);
    const workspace = await tx.doc(WorkspaceDoc, api.conversationId);
    const current = workspace.mode ?? 'host';

    // A claim without a branch is a prepare that never finished, not a worktree.
    if (workspace.workspace && workspace.branch && current !== runtime) {
      throw new Error(
        `This worktree already runs on ${current === 'host' ? 'the host' : 'a dev container'}; its runtime is fixed once it exists.`,
      );
    }

    item.workspaceRuntime = runtime;
  }, context);

const recordWorkspace = async (
  tx: Tx,
  id: ConversationId,
  prepared: Pick<Awaited<ReturnType<Workspaces['prepare']>>, 'workspace' | 'branch' | 'mode'>,
) => {
  const current = await requireItem(tx, id);

  current.workspace = prepared.workspace;
  current.branch = prepared.branch;
  current.workspaceRuntime = prepared.mode;

  if (isChat(current)) current.workspaceMode = 'worktree';

  current.updatedAt = new Date().toISOString();
  await configure(tx, id, { cwd: prepared.workspace });
};

const prepareWorkspaceTool = (
  workspaces: () => Workspaces,
  readWorkflows: ReadWorkflows,
  executable?: string,
) =>
  defineTool({
    ...toolRegistration('prepare_workspace'),
    description:
      'Prepare the workspace initially: create or reuse its worktree, install dependencies, start selected services and move into it. Pass `runtime` only if the owner requested one; otherwise use their app choice. Runtime is fixed once the worktree exists. Call it once, not to restart services; its result says how to manage them.',
    parameters: obj({
      branch: str({ pattern: BRANCH_NAME.source }),
      services: arr(str({ maxLength: 60 }), { maxItems: 10 }),
      runtime: opt(StringEnum(['host', 'container'] as const)),
    }),
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'prepare_workspace', context);

      const item = (await api.snapshot(ItemDoc, api.conversationId, context))?.item;

      if (!item?.sourceRepo) throw new Error('This ticket has no repository.');

      refuseSandboxed(item);

      if (item.plainFolder) {
        throw new Error("This chat's directory isn't a git repository, so it has no worktrees.");
      }

      const refusal = hasStages(item)
        ? stageRefusal(item, 'prepareWorkspace', itemWorkflow(await readWorkflows(), item))
        : undefined;

      if (refusal) throw new Error(refusal);

      if (args.runtime) await chooseRuntime(api, args.runtime, context);

      const prepared = await workspaces().prepare(
        api.conversationId,
        {
          key: item.key,
          sourceRepo: item.sourceRepo,
          branch: args.branch,
          services: args.services,
        },
        (step) => api.output(`${step}…\n`),
        context,
      );

      await api.commit((tx) => recordWorkspace(tx, api.conversationId, prepared), context);

      return {
        output: [
          {
            type: 'text',
            text: workspaceReport(prepared, executable ?? cliExecutable()),
          },
        ],
      };
    },
  });

const chooseProjectTool = (
  readSettings: ReadSettings,
  projectDirectories: () => Promise<string[]>,
) =>
  defineTool({
    ...toolRegistration('choose_project'),
    description:
      "Move a Jira ticket to another of the repositories its Jira project links, before its worktree exists. Pass that repository's path, from the list the ticket gave you.",
    parameters: obj({ path: str({ minLength: 1, maxLength: 4096 }) }),
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'choose_project', context);

      const item = (await api.snapshot(ItemDoc, api.conversationId, context))?.item;

      if (item?.source !== 'jira') {
        throw new Error('Only a Jira ticket chooses among the projects its key links.');
      }

      const choices = ticketProjects(await readSettings(), item.key, await projectDirectories());

      if (!choices.includes(args.path)) {
        throw new Error(
          choices.length
            ? `Choose one of the projects ${item.key} links: ${choices.join(', ')}.`
            : `${item.key}'s Jira project links no projects now.`,
        );
      }

      await api.commit(async (tx) => {
        const current = await requireItem(tx, api.conversationId);

        if (current.workspace) {
          throw new Error('The worktree already exists, so the repository can no longer change.');
        }

        current.sourceRepo = args.path;
        await configure(tx, api.conversationId, { cwd: args.path });
      }, context);

      return textOutput(
        `${item.key} now works in ${args.path}, which is your working directory until you prepare its worktree.`,
      );
    },
  });

export const createWorkspaceTools = (
  workspaces: () => Workspaces,
  readSettings: ReadSettings,
  projectDirectories: () => Promise<string[]>,
  readWorkflows: ReadWorkflows,
  executable?: string,
) => [
  listServicesTool(workspaces),
  prepareWorkspaceTool(workspaces, readWorkflows, executable),
  chooseProjectTool(readSettings, projectDirectories),
];

const countText = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
