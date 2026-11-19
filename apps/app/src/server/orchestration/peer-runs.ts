import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { LinkMember } from '@visor/shared/link';
import {
  LinkedRepositoryRequestSchema,
  type LinkedRunBundleRequest,
  LinkedRunBundleRequestSchema,
  type LinkedRunLook,
  type LinkedRunReply,
  type LinkedRunRequest,
  LinkedRunRequestSchema,
} from '@visor/shared/linked-runs';
import { parseRequest, RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';
import type { AgentSettings, ModelChoice, RunState } from '@visor/shared/types';
import { itemPage } from '@visor/shared/web-shell';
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
import { movingBundle } from './move-bundle';
import { type FetchBundle, plainReason } from './peer-carry';
import {
  type CloneDependencies,
  createPeerStarts,
  type Peer,
  type PeerStarts,
  repositoryAnswer,
} from './peer-starts';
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
  /** Saves a run's branch from another instance to a file, for a run that moved here. */
  fetchBundle: FetchBundle;
  /** Where a run's branch is written while it travels between instances. */
  temp: string;
  /** Removes a conversation as the owner's Remove does. */
  removeConversation?: (key: string) => Promise<unknown>;
  owner?: OwnerPrincipal;
};

const refused = (reason: string): LinkedRunReply => ({ refused: reason });

/**
 * A run's key here, from who asked, the conversation there that split and the run's key there, so
 * the same start always finds the same run and no caller can name another's.
 */
const peerRunKey = (caller: Peer, request: Pick<LinkedRunRequest, 'origin' | 'run' | 'chat'>) =>
  runKey(`${caller.url} ${request.origin}`, request.run, Boolean(request.chat));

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

const runOfFor = (caller: Peer, request: Extract<LinkedRunRequest, { action: 'start' }>) => ({
  key: request.origin,
  summary: request.summary,
  ...(request.stem ? { stem: request.stem } : {}),
  instance: { url: caller.url, name: caller.name, path: request.path },
  state: 'working' as const,
});

const startStaged = async (
  dependencies: PeerRunDependencies,
  caller: Peer,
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
      ...(request.carry ? { carry: request.carry.branch } : {}),
      mode: 'auto',
      runOf: runOfFor(caller, request),
      origin: 'agent',
      guarded: true,
      ...(request.sandboxed ? { sandboxed: true } : {}),
      ...(request.unattended ? { unattended: true } : {}),
      ...(request.model ? { agent: await dependencies.agentFor(request.model) } : {}),
    },
    owner,
  );

  return { key: ticket.key };
};

const startPlain = async (
  dependencies: PeerRunDependencies,
  caller: Peer,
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
    {
      guarded: true,
      ...(request.sandboxed ? { sandboxed: true } : {}),
      ...(request.unattended ? { unattended: true } : {}),
    },
    request.model,
    key,
  );

  const conversation = await dependencies.engine().conversationFor(key);

  // A chat takes its first line for a title, which for a run is its brief; it goes by its part's.
  await conversation.commit(async (tx) => {
    const started = await requireItem(tx, conversation.id);

    started.runOf = runOfFor(caller, request);
    started.summary = request.title;
  }, dependencies.context);

  return { key };
};

// A run in a repository works in this instance's checkout of it. One whose checkout has to be
// cloned first, or that moved here and brings its branch, starts in the background: either can
// take longer than the call that asked.
const start = async (
  dependencies: PeerRunDependencies,
  starts: PeerStarts,
  caller: Peer,
  request: Extract<LinkedRunRequest, { action: 'start' }>,
): Promise<LinkedRunReply> => {
  const found = await runHere(dependencies, caller, request);

  if (found && isOwn(found.item, caller)) return { key: found.key };

  // Released, it's the owner's own conversation now, which no start may take back.
  if (found)
    return refused(
      `"${found.item.summary}" stands on its own here now, so it doesn't start again as a run. Start the split again for a new run.`,
    );

  const project = request.repository && (await dependencies.projectFor(request.repository));
  const cloning = Boolean(request.repository && !project);

  if (cloning || request.carry)
    return starts.begin(peerRunKey(caller, request), caller, request, cloning);

  // Stopped before it got here, or failed before: that try never starts after all.
  const replay = await starts.replay(peerRunKey(caller, request), request.attempt);

  return replay ?? startNow(dependencies, caller, request, project || undefined);
};

// A run this instance won't take, like one with a model it can't use, is refused with the reason,
// rather than answered as a request it didn't understand.
const startNow = (
  dependencies: PeerRunDependencies,
  caller: Peer,
  request: Extract<LinkedRunRequest, { action: 'start' }>,
  project: string | undefined,
) =>
  (request.chat
    ? startPlain(dependencies, caller, request, project)
    : startStaged(dependencies, caller, request, project)
  ).catch((error: unknown) => {
    if (error instanceof RequestError && error.code === 'invalid-request')
      return refused(plainReason(error, [project]));

    throw error;
  });

// The conversation a run this caller started would be here, whoever it answers to now.
const runHere = async (
  dependencies: PeerRunDependencies,
  caller: Peer,
  request: Pick<LinkedRunRequest, 'origin' | 'run' | 'chat'>,
) => {
  const key = peerRunKey(caller, request);
  const harness = dependencies.harness();

  const id = ticketId(
    await harness.snapshot(BoardDoc, dependencies.root().id, dependencies.context),
    key,
  );

  const item = id && (await harness.snapshot(ItemDoc, id, dependencies.context))?.item;

  return item ? { key, item } : undefined;
};

const isOwn = (item: StoredItem, caller: Peer) => item.runOf?.instance?.url === caller.url;

// The run this caller started, by the key it re-derives, or nothing when it isn't one.
const ownRun = async (
  dependencies: PeerRunDependencies,
  caller: Peer,
  request: Pick<LinkedRunRequest, 'origin' | 'run' | 'chat'>,
) => {
  const found = await runHere(dependencies, caller, request);

  return found && isOwn(found.item, caller) ? found : undefined;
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

// Changes in the run's worktree not committed, which a move would leave behind.
const dirtyAt = async (item: StoredItem) => {
  if (!item.workspace) return false;

  const { stdout, code } = await captureGit(['-C', item.workspace, 'status', '--porcelain'], {
    stderr: 'ignore',
  });

  return code === 0 && stdout.trim() !== '';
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
    ...(seen.provider ? { provider: seen.provider } : {}),
    ...(seen.branch ? { branch: seen.branch } : {}),
    ...(head ? { head } : {}),
    ...(seen.heard ? { heard: seen.heard } : {}),
    ...((await dirtyAt(item)) ? { dirty: true as const } : {}),
  };

  return { key, look: answer };
};

// The conversation that started the run is gone: a run still working stops, and every one
// stands on its own here from then on, or goes too when the owner removed it with its runs.
const release = async (
  dependencies: PeerRunDependencies,
  key: string,
  remove: boolean,
): Promise<LinkedRunReply> => {
  const read = await dependencies.readRun(key);

  if (read?.ticket.status === 'running') await stopHere(dependencies, key);

  const conversation = await dependencies.engine().conversationFor(key);

  await conversation.commit(async (tx) => {
    delete (await requireItem(tx, conversation.id)).runOf;
  }, dependencies.context);

  if (!remove || !dependencies.removeConversation) return { key };

  await dependencies.removeConversation(key);

  return { key, removed: true };
};

// A run still waiting to start isn't a conversation yet: a look says how it stands, and stopping
// or releasing it calls its start off.
const actPending = async (
  starts: PeerStarts,
  key: string,
  request: Exclude<LinkedRunRequest, { action: 'start' }>,
): Promise<LinkedRunReply | undefined> => {
  if (request.action === 'look') return starts.lookFor(key);

  if (request.action === 'stop' || request.action === 'release')
    return (await starts.cancel(key, request.attempt))
      ? { key, ...(request.action === 'release' && request.remove ? { removed: true } : {}) }
      : undefined;

  return undefined;
};

const act = async (
  dependencies: PeerRunDependencies,
  starts: PeerStarts,
  caller: Peer,
  request: Exclude<LinkedRunRequest, { action: 'start' }>,
): Promise<LinkedRunReply> => {
  const found = await runHere(dependencies, caller, request);
  const own = found && isOwn(found.item, caller) ? found : undefined;

  // One it released is the owner's own conversation now, which it neither stops nor removes.
  if (found && !own) return refused(`That isn't a run ${caller.name} started here.`);

  const pending = !own && (await actPending(starts, peerRunKey(caller, request), request));

  if (pending) return pending;

  if (!own) return refused(`That isn't a run ${caller.name} started here.`);

  if (request.action === 'look') return look(dependencies, own.key, own.item);

  if (request.action === 'release') return release(dependencies, own.key, Boolean(request.remove));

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
  caller: Peer,
  request: LinkedRunBundleRequest,
) => {
  const own = await ownRun(dependencies, caller, request);

  if (!own) return movingBundle(dependencies, caller, request);

  const repository = own.item.workspace ?? own.item.sourceRepo;

  if (!own.item.branch || !repository) return new Response(null, { status: 204 });

  if ((await repositoryIdentity(repository)) !== request.repository)
    return json(409, { error: 'That run works in another repository.' });

  return bundleReply(repository, own.item.branch, Boolean(request.full), dependencies.temp);
};

// A run's page here, so the instance that started it links to it without building the route.
const withPage = (reply: LinkedRunReply, request: LinkedRunRequest): LinkedRunReply =>
  'key' in reply
    ? {
        ...reply,
        path: itemPage({
          key: reply.key,
          kind: request.chat ? 'chat' : 'coding',
          repository: 'repository' in request ? request.repository : undefined,
        }),
      }
    : reply;

/**
 * Runs other linked instances start here as parts of their splits. Each is a conversation of this
 * instance's own, which only the instance that started it can look at, message or stop.
 */
export const createPeerRuns = (dependencies: CloneDependencies) => {
  const starts = createPeerStarts(dependencies, {
    start: (caller, request, project) => startNow(dependencies, caller, request, project),
    stop: async (key) => {
      await stopHere(dependencies, key);
    },
  });

  return {
    /** The task that gets a run ready here, cloning or bringing its branch, and starts it. */
    cloneTask: starts.task,
    /** Answers a run request; undefined for an unknown caller. */
    runFor: async (headers: Headers, input: unknown) => {
      const caller = dependencies.caller(headers);

      if (!caller) return undefined;

      const request = parseRequest(LinkedRunRequestSchema, input, 'Name the run and what to do.');

      const reply = await (request.action === 'start'
        ? start(dependencies, starts, caller, request)
        : act(dependencies, starts, caller, request).catch((error: unknown) => {
            if (error instanceof RequestError && error.code === 'not-found')
              return refused('That run is gone from this instance.');

            throw error;
          }));

      return withPage(reply, request);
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
    /** Whether this instance has a repository, or could clone it; undefined for an unknown caller. */
    repositoryFor: async (headers: Headers, input: unknown) =>
      dependencies.caller(headers)
        ? repositoryAnswer(
            dependencies,
            parseRequest(LinkedRepositoryRequestSchema, input, 'Name the repository.').repository,
          )
        : undefined,
  };
};
