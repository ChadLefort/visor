import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { LinkMember } from '@visor/shared/link';
import {
  type LinkedRunBundleRequest,
  LinkedRunBundleRequestSchema,
  type LinkedRunLook,
  type LinkedRunReply,
  type LinkedRunRequest,
  LinkedRunRequestSchema,
} from '@visor/shared/orchestration';
import { parseRequest, RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';
import type { AgentSettings, ModelChoice, RunState } from '@visor/shared/types';
import {
  runStages,
  startingWorkflow,
  storedWorkflowId,
  workflowLookup,
} from '@visor/shared/workflow-config';

import { json } from '@/lib/http/response.server';
import type { OwnerPrincipal } from '@/server/auth/principal';
import { projectWorkflowOf } from '@/server/chats/projects';
import { repositoryIdentity } from '@/server/chats/repository-identity';
import type { StartChat } from '@/server/chats/start-chat-tool';
import { captureGit } from '@/server/processes/git';
import {
  BoardDoc,
  ItemDoc,
  requireItem,
  type StoredItem,
  ticketId,
} from '@/server/workflow/documents';
import type { Engine } from '@/server/workflow/engine';

import { runKey } from './documents';
import { bundleReply } from './run-bundle';
import { lookOf, type RunRead } from './run-report';
import { reopen, stopHere } from './runs';

export type PeerRunDependencies = {
  engine: () => Engine;
  harness: () => Harness;
  root: () => Conversation;
  context: Context;
  readSettings: () => Promise<SettingsValues>;
  /** The linked instance a call comes from. */
  caller: (headers: Headers) => LinkMember | undefined;
  /** This instance's checkout of a repository, by its origin remote. */
  projectFor: (repository: string) => Promise<string | undefined>;
  agentFor: (model: ModelChoice) => Promise<AgentSettings>;
  startChat: StartChat;
  readRun: (key: string) => Promise<RunRead | null>;
  owner?: OwnerPrincipal;
};

const refused = (reason: string): LinkedRunReply => ({ refused: reason });

/**
 * A run's key here, from who asked, the conversation there that split and the run's key there, so
 * the same start always finds the same run and no caller can name another's.
 */
const peerRunKey = (
  caller: LinkMember,
  request: Pick<LinkedRunRequest, 'origin' | 'run' | 'chat'>,
) => runKey(`${caller.url} ${request.origin}`, request.run, Boolean(request.chat));

// The workflow a run follows here: the caller's hint when this instance has a workflow by that
// id, or else the one the project picks. Its plan comes with Visor's split lane in place, since a
// run's stages end where its lane hands back, whatever this instance's own switch says.
const runPlan = async (
  dependencies: PeerRunDependencies,
  request: Extract<LinkedRunRequest, { action: 'start' }>,
  project: string | undefined,
) => {
  const settings = await dependencies.readSettings();

  const workflow =
    (request.workflow && storedWorkflowId(settings, request.workflow)) ??
    startingWorkflow(settings, {
      projectWorkflow:
        project &&
        (await projectWorkflowOf(
          dependencies.harness(),
          dependencies.root(),
          dependencies.context,
          project,
        )),
    });

  const plan = runStages(workflowLookup({ ...settings, orchestrator: true })(workflow));

  return { workflow, plan: plan.map((stage) => stage.id) };
};

const runOfFor = (caller: LinkMember, request: Extract<LinkedRunRequest, { action: 'start' }>) => ({
  key: request.origin,
  summary: request.summary,
  instance: { url: caller.url, name: caller.name },
  state: 'working' as const,
});

const startStaged = async (
  dependencies: PeerRunDependencies,
  caller: LinkMember,
  request: Extract<LinkedRunRequest, { action: 'start' }>,
  project: string | undefined,
): Promise<LinkedRunReply> => {
  const { owner } = dependencies;

  if (!owner) return refused('This instance has no owner signed in to start runs for.');

  const { workflow, plan } = await runPlan(dependencies, request, project);

  if (!plan.length)
    return refused("This instance's workflow for that project has no stages a run does.");

  const ticket = await dependencies.engine().admit(
    {
      key: peerRunKey(caller, request),
      source: 'local',
      kind: project ? 'coding' : 'general',
      summary: request.title,
      description: request.brief,
      ...(project ? { sourceRepo: project } : {}),
      ...(workflow ? { workflow } : {}),
      plan,
      mode: 'auto',
      runOf: runOfFor(caller, request),
      origin: 'agent',
      guarded: true,
      ...(request.sandboxed ? { sandboxed: true } : {}),
      ...(request.model ? { agent: await dependencies.agentFor(request.model) } : {}),
    },
    owner,
  );

  return { key: ticket.key };
};

const startPlain = async (
  dependencies: PeerRunDependencies,
  caller: LinkMember,
  request: Extract<LinkedRunRequest, { action: 'start' }>,
  project: string | undefined,
): Promise<LinkedRunReply> => {
  const key = peerRunKey(caller, request);

  await dependencies.startChat(
    {
      content: request.brief,
      asides: [
        `This chat is one part of "${request.summary}" on ${caller.name}, which split its work into parts that run at the same time. Your answers go back there as reports.`,
      ],
      mode: project ? 'worktree' : 'folder',
      ...(project ? { folder: project } : {}),
    },
    { guarded: true, ...(request.sandboxed ? { sandboxed: true } : {}) },
    request.model,
    key,
  );

  const conversation = await dependencies.engine().conversationFor(key);

  await conversation.commit(async (tx) => {
    (await requireItem(tx, conversation.id)).runOf = runOfFor(caller, request);
  }, dependencies.context);

  return { key };
};

// A run in a repository works in this instance's checkout of it, which has to be a project here.
const start = async (
  dependencies: PeerRunDependencies,
  caller: LinkMember,
  request: Extract<LinkedRunRequest, { action: 'start' }>,
): Promise<LinkedRunReply> => {
  const project = request.repository && (await dependencies.projectFor(request.repository));

  if (request.repository && !project)
    return refused(
      `There's no checkout of ${request.repository} here. Add it as a project on this instance, then start the run again.`,
    );

  return request.chat
    ? startPlain(dependencies, caller, request, project || undefined)
    : startStaged(dependencies, caller, request, project || undefined);
};

// The run this caller started, by the key it re-derives, or nothing when it isn't one.
const ownRun = async (
  dependencies: PeerRunDependencies,
  caller: LinkMember,
  request: Pick<LinkedRunRequest, 'origin' | 'run' | 'chat'>,
) => {
  const key = peerRunKey(caller, request);
  const harness = dependencies.harness();

  const id = ticketId(
    await harness.snapshot(BoardDoc, dependencies.root().id, dependencies.context),
    key,
  );

  const item = id && (await harness.snapshot(ItemDoc, id, dependencies.context))?.item;

  return item && item.runOf?.instance?.url === caller.url ? { key, item } : undefined;
};

// The commit at the tip of the run's branch, which the caller fetches only when it moves.
const headOf = async (item: StoredItem) => {
  if (!item.branch || !item.workspace) return undefined;

  const { stdout, code } = await captureGit(
    ['-C', item.workspace, 'rev-parse', '--verify', `refs/heads/${item.branch}^{commit}`],
    { stderr: 'ignore' },
  );

  return code === 0 ? stdout.trim() : undefined;
};

// Keeps the run's own record of where it stands in step with what the caller hears.
const noteState = async (dependencies: PeerRunDependencies, key: string, state: RunState) => {
  const conversation = await dependencies.engine().conversationFor(key);

  await conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (item.runOf && item.runOf.state !== state) item.runOf.state = state;
  }, dependencies.context);
};

const look = async (dependencies: PeerRunDependencies, key: string, item: StoredItem) => {
  const read = await dependencies.readRun(key);

  if (!read) return refused('That run is gone from this instance.');

  const settings = await dependencies.readSettings();
  const seen = lookOf(read, workflowLookup({ ...settings, orchestrator: true }));
  const head = await headOf(item);

  await noteState(dependencies, key, seen.state);

  const answer: LinkedRunLook = {
    state: seen.state,
    mark: `${seen.mark}:${head ?? ''}`,
    ...(seen.waiting ? { waiting: seen.waiting } : {}),
    ...(seen.question ? { question: seen.question.slice(0, 2000) } : {}),
    ...(seen.answer ? { answer: seen.answer.slice(0, 20_000) } : {}),
    ...(seen.stage ? { stage: seen.stage } : {}),
    ...(seen.branch ? { branch: seen.branch } : {}),
    ...(head ? { head } : {}),
  };

  return { key, look: answer };
};

const act = async (
  dependencies: PeerRunDependencies,
  caller: LinkMember,
  request: Exclude<LinkedRunRequest, { action: 'start' }>,
): Promise<LinkedRunReply> => {
  const own = await ownRun(dependencies, caller, request);

  if (!own) return refused(`That isn't a run ${caller.name} started here.`);

  if (request.action === 'look') return look(dependencies, own.key, own.item);

  if (request.action === 'stop') {
    await stopHere(dependencies, own.key);

    return { key: own.key };
  }

  const instructions = await reopen(dependencies, own.key);

  await dependencies
    .engine()
    .message(
      own.key,
      instructions ? `${request.message}\n\n${instructions}` : request.message,
      'followUp',
      `peer-message:${crypto.randomUUID()}`,
    );

  return { key: own.key };
};

// A run's branch for the instance that started it, from the checkout it works in, and only when
// both mean the same repository.
const bundleFor = async (
  dependencies: PeerRunDependencies,
  caller: LinkMember,
  request: LinkedRunBundleRequest,
) => {
  const own = await ownRun(dependencies, caller, request);

  if (!own) return json(404, { error: `That isn't a run ${caller.name} started here.` });

  const repository = own.item.workspace ?? own.item.sourceRepo;

  if (!own.item.branch || !repository) return new Response(null, { status: 204 });

  if ((await repositoryIdentity(repository)) !== request.repository)
    return json(409, { error: 'That run works in another repository.' });

  return bundleReply(repository, own.item.branch, Boolean(request.full));
};

/**
 * Runs other linked instances start here as parts of their splits. Each is a conversation of this
 * instance's own, which only the instance that started it can look at, message or stop.
 */
export const createPeerRuns = (dependencies: PeerRunDependencies) => ({
  /** Answers a run request; undefined for an unknown caller. */
  runFor: async (headers: Headers, input: unknown) => {
    const caller = dependencies.caller(headers);

    if (!caller) return undefined;

    const request = parseRequest(LinkedRunRequestSchema, input, 'Name the run and what to do.');

    return request.action === 'start'
      ? start(dependencies, caller, request)
      : act(dependencies, caller, request).catch((error: unknown) => {
          if (error instanceof RequestError && error.code === 'not-found')
            return refused('That run is gone from this instance.');

          throw error;
        });
  },
  /** A run's branch as a Git bundle; undefined for an unknown caller. */
  bundleFor: async (headers: Headers, input: unknown) => {
    const caller = dependencies.caller(headers);

    return caller
      ? bundleFor(
          dependencies,
          caller,
          parseRequest(LinkedRunBundleRequestSchema, input, 'Name the run and its repository.'),
        )
      : undefined;
  },
});
