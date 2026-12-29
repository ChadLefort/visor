import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { configure, defineTool } from '@earendil-works/pi-durable';
import type { ConversationId, ToolExecutionApi, Tx } from '@earendil-works/pi-durable';
import { arr, bool, obj, opt, str } from '@earendil-works/pi-schema';
import { hasStages, isChat, runsOffHost, WorkspaceRuntimeSchema } from '@visor/shared/chats/ticket';
import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { BRANCH_NAME, PULL_REQUEST_IN_TEXT } from '@visor/shared/github/github';
import { JIRA_KEY } from '@visor/shared/jira/jira-panel';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';
import {
  MANAGED_RESTART_GUIDANCE,
  STAGE_ID,
  STAGE_ID_LIMIT,
} from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';
import { stageRefusal } from '@visor/shared/workflow/workflow-policy';

import { cliExecutable } from '~/server/cli/executable';
import { councilWait } from '~/server/council/coordinator';
import { ticketProjects } from '~/server/jira/ticket-projects';
import { splitWait } from '~/server/orchestration/stages';
import type { ReadSettings } from '~/server/settings/repository';
import { textOutput } from '~/server/tools/text-output';
import type { ItemRuntime } from '~/server/vms/project-runtime';
import { RUNTIME_NAMES } from '~/server/workspaces/managed';
import type { Workspaces } from '~/server/workspaces/managed';

import { clearCompletedTodos } from './checklist';
import { ItemDoc, readOwner, requireItem, TodosDoc, WorkspaceDoc } from './documents';
import type { StoredItem } from './documents';
import { itemWorkflow } from './item-workflow';
import { relinkTickets } from './linked-tickets';
import { PRIMARY_ONLY, refuseSubagent } from './primary-only';
import { switchPull } from './pulls';
import { clearFinishedAgents } from './subagents/documents';
import type { ReadWorkflows } from './transitions';

const text = (maxLength: number) => str({ minLength: 1, maxLength });

export const stageId = str({ minLength: 1, maxLength: STAGE_ID_LIMIT, pattern: STAGE_ID.source });

export const stageWait = async (
  tx: Tx,
  id: ConversationId,
  item: StoredItem,
  workflow: WorkflowConfig,
  leaving: 'report' | 'back',
) =>
  (leaving === 'report' ? await splitWait(tx, id, item, workflow) : undefined) ??
  (await councilWait(tx, id));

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

  const known = item.links ?? [];
  const links = known.filter((link) => link.kind !== kind || link.target !== target);

  if (remove && links.length === known.length) {
    const others = known.filter((link) => link.kind === kind).map((link) => link.target);

    return `${target} isn't linked. ${others.length ? `Linked now: ${others.join(', ')}.` : `No ${kind} is.`}`;
  }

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
    'Keep a Jira ticket, GitHub pull request, http(s) URL or Docker container/Compose project beside this conversation, where the owner opens it. Ticket adds to the linked tickets, and the first one linked stays the primary; pull_request selects the current PR and keeps earlier PRs. Optional title labels a link or supplies the ticket summary. URL and container links keep the newest 12; linking again updates the title. Use remove only for URL or container links. Managed services and containers appear automatically.',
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

type Services = Awaited<ReturnType<Workspaces['listServices']>>;

const serviceWords = (services: Services) =>
  services
    .map(
      ({ id, kind, dependencies }) =>
        `\`${id}\` (${kind}${dependencies.length ? `, needs ${dependencies.join(', ')}` : ''})`,
    )
    .join('; ');

const unknownServices = (asked: readonly string[], services: Services) => {
  const known = new Set(services.map(({ id }) => id));
  const unknown = asked.filter((id) => !known.has(id));

  if (!unknown.length) return undefined;

  return services.length
    ? `This repository has no service ${unknown.join(', ')}. It can run ${serviceWords(services)}.`
    : 'This repository runs no services. Pass `services: []`.';
};

const managingLines = (workspace: string) => [
  "Manage only this workspace's managed services. Never kill arbitrary ports or touch another workspace's services unless the owner asks you to. Only `prepare_workspace` starts services, so Visor can list them for the owner and open their URLs. Call it again only for that, with every service you need: it can restart the ones that run and change their ports.",
  `Use this executable without asking again, with arguments \`managed status\`, \`managed stop\` or \`managed restart\`. JSON stdin: ${JSON.stringify({ workspace })}.`,
  'Restart preserves the managed environment, recorded ports and URLs. Omit `services` to restart all recorded services, or include only the recorded IDs to restart. Restart never starts/restarts unselected dependencies or recreates/restarts the global `visor-managed-proxy`.',
  MANAGED_RESTART_GUIDANCE,
];

const ownServerLine = (mode: WorkspaceRuntime) =>
  [
    "Visor manages no dev servers for this repository. If the work needs one, start the project's own dev script in the background on a free port, and stop it when you're done.",
    ...(mode === 'vm'
      ? [
          "It runs inside the VM, so check it from there, with curl: neither the owner nor the browser tools can open it, and don't give them its address.",
        ]
      : []),
    "Never kill a process you didn't start.",
  ].join(' ');

const workspaceReport = (
  prepared: Awaited<ReturnType<Workspaces['prepare']>>,
  executable: string,
  services: Services,
) => {
  const running = prepared.services.length
    ? [
        'Dev servers running (use these URLs, not the default ports):',
        ...prepared.services.map(
          (service) =>
            `- ${service.service}: ${service.origin}${service.local ? ` (also ${service.local})` : ''}`,
        ),
        'Their env files and logs (`managed-<service>.log` in `git rev-parse --absolute-git-dir`) are already set up.',
      ]
    : [
        services.length
          ? `No dev servers are running. This repository can run ${serviceWords(services)}. To start any, call \`prepare_workspace\` again with this branch and their IDs.`
          : ownServerLine(prepared.mode),
      ];

  return [
    `Worktree ready at ${prepared.workspace} on branch ${prepared.branch}.`,
    ...(prepared.mode === 'vm'
      ? [
          'Shell commands run in a Linux VM that sees the worktree at the same path. Run git, gh, jira and managed commands in separate shell calls, which Visor runs on the host, in code mode too.',
          "The project's Git hooks don't run in this worktree, because code in the VM could change them. Before you commit or push, run the project's own format, lint and check commands in the VM and fix what they report.",
        ]
      : []),
    ...running,
    `Host CLI path (checkout-built or bundled, not PATH; shown as JSON, not shell syntax): ${JSON.stringify(executable)}`,
    ...(services.length ? managingLines(prepared.workspace) : []),
    ...prepared.notes,
    'Your working directory is now the worktree.',
  ].join('\n');
};

const chooseRuntime = (api: ToolExecutionApi, runtime: WorkspaceRuntime, context: Context) =>
  api.commit(async (tx) => {
    const item = await requireItem(tx, api.conversationId);
    const workspace = await tx.doc(WorkspaceDoc, api.conversationId);
    const current = workspace.mode ?? 'host';

    if (item.origin === 'agent' && runsOffHost(item.workspaceRuntime) && !runsOffHost(runtime)) {
      throw new Error(
        "This conversation was started to run in a VM, so you can't move it to the computer. If its VM can't be made, say why and stop.",
      );
    }

    // A claim without a branch is a prepare that never finished, not a worktree.
    if (workspace.workspace && workspace.branch && current !== runtime) {
      throw new Error(
        `This worktree already runs on ${RUNTIME_NAMES[current]}; its runtime is fixed once it exists.`,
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

type WorktreeCouncil = (conversation: ConversationId) => Promise<string | undefined>;

const prepareWorkspaceTool = (
  workspaces: () => Workspaces,
  readWorkflows: ReadWorkflows,
  worktreeCouncil: WorktreeCouncil,
) =>
  defineTool({
    ...toolRegistration('prepare_workspace'),
    description:
      'Prepare the workspace: create or reuse its worktree, install dependencies, start selected services and move into it. A branch already checked out in another worktree of the repository, under any folder name, moves the conversation into that worktree, so pass its branch to work there. Pass the IDs of the dev services the work needs, or an empty list (`[]`): an ID the repository lacks is refused with the ones it can run, and with an empty list the result lists them. Pass `runtime` only if the owner requested one; otherwise use their app choice. Runtime is fixed once the worktree exists. Call it again only to start services, never to restart them; its result says how to manage them.',
    parameters: obj({
      branch: str({ pattern: BRANCH_NAME.source }),
      services: arr(str({ maxLength: 60 }), { maxItems: 10 }),
      runtime: opt(StringEnum(WorkspaceRuntimeSchema.options)),
    }),
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'prepare_workspace', context);

      const item = (await api.snapshot(ItemDoc, api.conversationId, context))?.item;

      if (!item?.sourceRepo) throw new Error('This ticket has no repository.');

      refuseSandboxed(item);

      if (item.plainFolder) {
        throw new Error("This chat's directory isn't a git repository, so it has no worktrees.");
      }

      const services = await workspaces().listServices(item.sourceRepo, context);

      const refusal = hasStages(item)
        ? stageRefusal(item, 'prepareWorkspace', itemWorkflow(await readWorkflows(), item))
        : undefined;

      if (refusal) {
        const available = services.length
          ? `This repository can run ${serviceWords(services)}.`
          : 'This repository runs no services.';

        throw new Error(`${refusal} ${available}`);
      }

      const unknown = unknownServices(args.services, services);

      if (unknown) throw new Error(unknown);

      if (args.runtime) await chooseRuntime(api, args.runtime, context);

      const prepared = await workspaces().prepare(
        api.conversationId,
        {
          key: item.key,
          sourceRepo: item.sourceRepo,
          branch: args.branch,
          startedOn: item.branch,
          services: args.services,
        },
        (step) => api.output(`${step}…\n`),
        context,
      );

      await api.commit((tx) => recordWorkspace(tx, api.conversationId, prepared), context);

      const report = workspaceReport(prepared, cliExecutable(), services);
      const council = await worktreeCouncil(api.conversationId);

      return textOutput(council ? `${report}\n\n${council}` : report);
    },
  });

const chooseProjectTool = (
  readSettings: ReadSettings,
  projectDirectories: () => Promise<string[]>,
  runtimeOf: (project: string) => Promise<ItemRuntime>,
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

      if (runsOffHost((await runtimeOf(args.path)).workspaceRuntime)) {
        throw new Error(
          `${args.path} runs in a VM, and a ticket can’t move into one. Tell the owner that ${item.key} belongs there and what you found, so they can start it again in that project.`,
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
  runtimeOf: (project: string) => Promise<ItemRuntime>,
  worktreeCouncil: WorktreeCouncil,
) =>
  [
    prepareWorkspaceTool(workspaces, readWorkflows, worktreeCouncil),
    chooseProjectTool(readSettings, projectDirectories, runtimeOf),
  ] as const;

const countText = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
