import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { RunState } from '@visor/shared/chats/ticket';
import type { LinkMember } from '@visor/shared/link/link';
import type { AgentSettings, ModelChoice } from '@visor/shared/models/model-options';
import { itemPage } from '@visor/shared/navigation/web-shell';
import { parseRequest, RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import {
  runStages,
  startingWorkflow,
  storedWorkflowId,
  workflowLookup,
} from '@visor/shared/workflow/workflow-config';

import { json } from '~/lib/http/response.server';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { projectWorkflowOf } from '~/server/chats/projects';
import type { StartChat } from '~/server/chats/start-chat-tool';
import { repositoryIdentity } from '~/server/git/repository-identity';
import { hasUncommittedChanges } from '~/server/git/status';
import { captureGit } from '~/server/processes/git';
import { BoardDoc, ItemDoc, requireItem, ticketId } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';
import { receivedWord } from '~/server/workflow/owners-word';

import { createCloner } from './clone';
import { runKey } from './documents';
import { execBundle } from './exec';
import {
  LinkedRepositoryRequestSchema,
  LinkedRunBundleRequestSchema,
  LinkedRunRequestSchema,
} from './linked-runs';
import type {
  LinkedRunBundleRequest,
  LinkedRunLook,
  LinkedRunReply,
  LinkedRunRequest,
} from './linked-runs';
import { movingBundle } from './move-bundle';
import { plainReason } from './peer-carry';
import { createPeerExec } from './peer-exec';
import { createPeerStarts, repositoryAnswer } from './peer-starts';
import type { CloneDependencies, Peer, PeerStarts } from './peer-starts';
import { bundleReply } from './run-bundle';
import type { FetchBundle } from './run-bundle';
import { lookOf } from './run-report';
import type { RunRead } from './run-report';
import { reopen, stopHere } from './runs';

export type PeerRunDependencies = {
  engine: () => Engine;
  harness: () => Harness;
  root: () => Conversation;
  context: Context;
  readSettings: () => Promise<SettingsValues>;
  projectFor: (repository: string) => Promise<string | undefined>;
  agentFor: (model: ModelChoice) => Promise<AgentSettings>;
  startChat: StartChat;
  readRun: (key: string) => Promise<RunRead | null>;
  noteRunState: (key: string, state: RunState) => Promise<void>;
  fetchBundle: FetchBundle;
  temp: string;
  removeConversation: (key: string) => Promise<unknown>;
  owner?: OwnerPrincipal;
};

const refused = (reason: string): LinkedRunReply => ({ refused: reason });

/**
 * A run's key here, from who asked, the conversation there that split and the run's key there, so
 * the same start always finds the same run and no caller can name another's.
 */
export const peerRunKey = (
  caller: Peer,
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

  if (!plan.length) {
    return refused("This instance's workflow for that project has no stages a run does.");
  }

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
        request.carry
          ? `This chat carries on one part of "${request.summary}" on ${caller.name}, from the branch \`${request.carry.branch}\`, where an earlier run of it left its work. Call \`prepare_workspace\` with exactly that branch and build on it. Your answers go back there as reports.`
          : `This chat is one part of "${request.summary}" on ${caller.name}, which split its work into parts that run at the same time. Your answers go back there as reports.`,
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

  if (found) {
    return refused(
      `"${found.item.summary}" stands on its own here now, so it doesn't start again as a run. Start the split again for a new run.`,
    );
  }

  const project = request.repository && (await dependencies.projectFor(request.repository));
  const cloning = Boolean(request.repository && !project);

  if (cloning || request.carry) {
    return starts.begin(peerRunKey(caller, request), caller, request, cloning);
  }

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
    if (error instanceof RequestError && error.code === 'invalid-request') {
      return refused(plainReason(error, [project]));
    }

    throw error;
  });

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

const ownRun = async (
  dependencies: PeerRunDependencies,
  caller: Peer,
  request: Pick<LinkedRunRequest, 'origin' | 'run' | 'chat'>,
) => {
  const found = await runHere(dependencies, caller, request);

  return found && isOwn(found.item, caller) ? found : undefined;
};

const headOf = async (item: StoredItem) => {
  if (!item.branch || !item.workspace) return undefined;

  const { stdout, code } = await captureGit(
    ['-C', item.workspace, 'rev-parse', '--verify', `refs/heads/${item.branch}^{commit}`],
    { stderr: 'ignore' },
  );

  return code === 0 ? stdout.trim() : undefined;
};

const dirtyAt = async (item: StoredItem) =>
  Boolean(item.workspace && (await hasUncommittedChanges(item.workspace)));

const look = async (dependencies: PeerRunDependencies, key: string, item: StoredItem) => {
  const read = await dependencies.readRun(key);

  if (!read) return refused('That run is gone from this instance.');

  const settings = await dependencies.readSettings();
  const seen = lookOf(read, workflowLookup({ ...settings, orchestrator: true }));
  const head = await headOf(item);

  await dependencies.noteRunState(key, seen.state);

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

  if (!remove) return { key };

  await dependencies.removeConversation(key);

  return { key, removed: true };
};

const actPending = async (
  starts: PeerStarts,
  key: string,
  request: Exclude<LinkedRunRequest, { action: 'start' }>,
): Promise<LinkedRunReply | undefined> => {
  if (request.action === 'look') return starts.lookFor(key);

  if (request.action === 'stop' || request.action === 'release') {
    return (await starts.cancel(key, request.attempt))
      ? { key, ...(request.action === 'release' && request.remove ? { removed: true } : {}) }
      : undefined;
  }

  return undefined;
};

const hear = async (
  dependencies: PeerRunDependencies,
  { key, item }: { key: string; item: StoredItem },
  request: Extract<LinkedRunRequest, { action: 'message' }>,
) => {
  const requestId = `peer-message:${request.id ?? crypto.randomUUID()}`;

  const known = await dependencies
    .harness()
    .commit((tx) => tx.submissionByRequest(item.conversationId, requestId), dependencies.context);

  if (known) return;

  const instructions = await reopen(dependencies, key);

  await dependencies
    .engine()
    .message(
      key,
      instructions ? `${request.message}\n\n${instructions}` : request.message,
      'followUp',
      requestId,
      undefined,
      undefined,
      request.word && receivedWord(request.word),
    );
};

const act = async (
  dependencies: PeerRunDependencies,
  starts: PeerStarts,
  caller: Peer,
  request: Exclude<LinkedRunRequest, { action: 'start' }>,
): Promise<LinkedRunReply> => {
  const found = await runHere(dependencies, caller, request);
  const own = found && isOwn(found.item, caller) ? found : undefined;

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

  await hear(dependencies, own, request);

  return { key: own.key };
};

const bundleFor = async (
  dependencies: PeerRunDependencies,
  caller: Peer,
  request: LinkedRunBundleRequest,
) => {
  if (request.exec) return execBundle(dependencies, caller, request);

  const own = await ownRun(dependencies, caller, request);

  if (!own) return movingBundle(dependencies, caller, request);

  const repository = own.item.workspace ?? own.item.sourceRepo;

  if (!own.item.branch || !repository) return new Response(null, { status: 204 });

  if ((await repositoryIdentity(repository)) !== request.repository) {
    return json(409, { error: 'That run works in another repository.' });
  }

  return bundleReply(
    repository,
    `refs/heads/${own.item.branch}`,
    Boolean(request.full),
    dependencies.temp,
  );
};

export const withPage = (reply: LinkedRunReply, request: LinkedRunRequest): LinkedRunReply =>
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

export const parseLinkedRun = (input: unknown) =>
  parseRequest(LinkedRunRequestSchema, input, 'Name the run and what to do.');

export const parseLinkedRunBundle = (input: unknown) =>
  parseRequest(LinkedRunBundleRequestSchema, input, 'Name the run and its repository.');

export const parseLinkedRepository = (input: unknown) =>
  parseRequest(LinkedRepositoryRequestSchema, input, 'Name the repository.');

export const createPeerRuns = (dependencies: CloneDependencies, execMinuteMs?: number) => {
  const cloneOnce = createCloner();

  const starts = createPeerStarts(
    dependencies,
    {
      start: (caller, request, project) => startNow(dependencies, caller, request, project),
      stop: async (key) => {
        await stopHere(dependencies, key);
      },
    },
    cloneOnce,
  );

  const exec = createPeerExec(dependencies, cloneOnce, execMinuteMs);

  return {
    cloneTask: starts.task,
    execTask: exec.task,
    execFor: exec.execFor,
    runFor: async (caller: LinkMember, request: LinkedRunRequest) => {
      const reply = await (request.action === 'start'
        ? start(dependencies, starts, caller, request)
        : act(dependencies, starts, caller, request).catch((error: unknown) => {
            if (error instanceof RequestError && error.code === 'not-found') {
              return refused('That run is gone from this instance.');
            }

            throw error;
          }));

      return withPage(reply, request);
    },
    bundleFor: async (caller: LinkMember, request: LinkedRunBundleRequest) =>
      bundleFor(dependencies, caller, request),
    repositoryFor: async ({ repository }: ReturnType<typeof parseLinkedRepository>) =>
      repositoryAnswer(dependencies, repository),
    commands: exec.working,
  };
};

export type PeerRuns = ReturnType<typeof createPeerRuns>;
