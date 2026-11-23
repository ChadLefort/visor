import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { CombineRuns, EditSplit, SplitLine } from '@visor/shared/orchestration';
import { RequestError } from '@visor/shared/responses';
import type { RunState } from '@visor/shared/types';
import { workflowLookup } from '@visor/shared/workflow-config';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { createProjectActions, projectFolders } from '@/server/chats/projects';
import { waitForIdleChat } from '@/server/chats/read-turn';
import { checkoutOf, repositoryIdentity } from '@/server/chats/repository-identity';
import type { StartChat } from '@/server/chats/start-chat-tool';
import { readTicketState } from '@/server/conversations/tickets';
import type { FolderRules } from '@/server/folders/owner-folders';
import type { LinkService } from '@/server/link/service';
import type { ApplicationModelState } from '@/server/models/application-models';
import { chosenAgentSettings } from '@/server/models/ticket-agent-settings';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { ensureTask } from '@/server/runtime/harness';
import { readTranscript } from '@/server/runtime/snapshot/snapshot';
import type { ReadSettings } from '@/server/settings/repository';
import { ItemDoc, requireItem } from '@/server/workflow/documents';
import type { Engine } from '@/server/workflow/engine';

import { carryOnRun } from './carry-on';
import type { CloneRepository } from './clone';
import { combineRuns } from './combine';
import { SplitDoc, type StoredRun } from './documents';
import { finishMove, type MoveDependencies, moveRun } from './move';
import { createPeerRuns } from './peer-runs';
import { type LandingDependencies, landRemote } from './remote-landing';
import { lookRemote, peersOf } from './remote-runs';
import { createRunInstances } from './run-instances';
import { createRunReportTask, type MoveOutcome, type RunLook, type RunRead } from './run-report';
import { stopRun } from './runs';
import {
  editSplit,
  readSplit,
  type RunWatchInput,
  type SplitDependencies,
  startSplit,
} from './split';
import { createOrchestrationTools } from './tools';

const context = BACKGROUND_CONTEXT;

type OrchestrationOptions = {
  late: FeatureContext & {
    engine: () => Engine;
    link: () => LinkService;
    removeChat: (key: string) => Promise<unknown>;
  };
  /** Who runs other instances start here work for. */
  owner?: OwnerPrincipal;
  modelState: ApplicationModelState;
  readSettings: ReadSettings;
  startChat: StartChat;
  /** How long a run's watcher waits between looks, which tests shorten. */
  pollMs?: number;
  /** How long a move waits on an instance that doesn't answer at all, which tests shorten. */
  moveWaitMs?: number;
  /** What a folder the owner chooses is checked against, a clone folder included. */
  folderRules: () => FolderRules;
  /** Clones a repository a run here waits on. */
  clone: CloneRepository;
  /** Where a run's branch is written while it travels between instances. */
  temp: string;
};

// A run, or null once it's gone. The owner's shell commands aren't the run's own turns.
const runReader =
  (late: OrchestrationOptions['late']) =>
  async (key: string): Promise<RunRead | null> => {
    const conversation = await late
      .engine()
      .conversationFor(key)
      .catch((error: unknown) => {
        if (error instanceof RequestError && error.code === 'not-found') return null;

        throw error;
      });

    if (!conversation) return null;

    return late.harness().commit(
      async (tx) => ({
        ticket: await readTicketState(tx, conversation.id),
        messages: (await readTranscript(tx, conversation.id)).messages.filter(
          (message) => !message.shell,
        ),
      }),
      context,
    );
  };

// Tells a run here where it stands as a run, for its own row in the lists.
const runStateNoter =
  (late: OrchestrationOptions['late']) => async (key: string, state: RunState) => {
    const conversation = await late.engine().conversationFor(key);

    await conversation.commit(async (tx) => {
      const item = await requireItem(tx, conversation.id);

      if (item.runOf && item.runOf.state !== state) item.runOf.state = state;
    }, context);
  };

// Where a branch from another instance lands, and how this one fetches it.
const landingOf = ({ late, temp }: OrchestrationOptions): LandingDependencies => ({
  temp,
  harness: late.harness,
  conversationFor: (key) => late.engine().conversationFor(key),
  context,
  identity: repositoryIdentity,
  fetchBundle: (url, request, dest) => late.link().fetchRunBundle(url, request, dest),
});

// This instance as its linked group names it, when it is linked.
const selfOf = (link: () => LinkService) => () => {
  const view = link().view();
  const self = view.linked ? view.members.find((member) => member.url === view.self) : undefined;

  return self && { url: self.url, name: self.name };
};

const createWatcher = (
  options: OrchestrationOptions,
  finish: (input: RunWatchInput, run: StoredRun, look: RunLook) => Promise<MoveOutcome>,
) => {
  const { late, readSettings, pollMs } = options;
  const peers = peersOf(late.link);

  return createRunReportTask({
    readRun: runReader(late),
    lookRemote: (input) => lookRemote(peers, input),
    landRemote: (input, look) => landRemote(landingOf(options), input, look),
    finishMove: finish,
    noteRunState: runStateNoter(late),
    stored: async (orchestrator, key) => {
      const harness = late.harness();
      const item = (await harness.snapshot(ItemDoc, orchestrator.id, context))?.item;
      const split = await harness.snapshot(SplitDoc, orchestrator.id, context);
      const run = split?.runs.find((each) => each.key === key);

      return {
        ...(item ? { item } : {}),
        ...(run ? { run } : {}),
        ...(split?.mode === 'chat' ? { chat: true } : {}),
      };
    },
    waitForIdle: (...wait) => waitForIdleChat(late.engine(), ...wait),
    conversationFor: (key) => late.engine().conversationFor(key),
    readWorkflows: async () => workflowLookup(await readSettings()),
    ...(pollMs === undefined ? {} : { pollMs, idlePollMs: pollMs }),
  });
};

// Runs other linked instances start here, cloning a repository first when the owner allows it.
const createReceiver = (options: OrchestrationOptions, dependencies: SplitDependencies) => {
  const { late, owner, folderRules, clone, temp } = options;
  const projects = createProjectActions({ ...late, removeChats: async () => {}, folderRules });

  return createPeerRuns({
    ...dependencies,
    caller: (headers) => late.link().caller(headers),
    projectFor: async (repository) =>
      checkoutOf(await projectFolders(late.harness(), late.root(), context), repository),
    readRun: runReader(late),
    fetchBundle: (url, request, dest) => late.link().fetchRunBundle(url, request, dest),
    removeConversation: (key) => late.removeChat(key),
    clone,
    folderRules,
    temp,
    addProject: (path) => projects.addProject({ path }),
    ...(owner ? { owner } : {}),
  });
};

/**
 * Splitting work into runs: the tools the splitting conversation uses, the owner's Start, edits,
 * Stop and moves, the watcher that brings each run's reports back, and the runs other instances
 * start here.
 */
// What the owner does to a split, each change answered with the split as it is now.
const splitActions = (dependencies: SplitDependencies, moving: MoveDependencies) => ({
  readSplit: (key: string) => readSplit(dependencies, key),
  editSplit: (key: string, input: EditSplit) => editSplit(dependencies, key, input),
  startSplit: (key: string, lines?: readonly SplitLine[]) => startSplit(dependencies, key, lines),
  stopRun: async (key: string, run: string) => {
    await stopRun(dependencies, key, run);

    return readSplit(dependencies, key);
  },
  carryOnRun: async (key: string, run: string, stage: string) => {
    await carryOnRun(dependencies, key, run, stage);

    return readSplit(dependencies, key);
  },
  combineRuns: (key: string, input: CombineRuns) => combineRuns(dependencies, key, input),
  moveRun: async (key: string, run: string, instance: string) => {
    await moveRun(moving, key, run, instance);

    return readSplit(dependencies, key);
  },
});

export const createOrchestration = (options: OrchestrationOptions) => {
  const { late, modelState, readSettings, startChat } = options;

  // The watcher only finishes a move once a run is under way, long after `moving` is set below.
  const runReportTask = createWatcher(options, (input, run, look) =>
    finishMove(moving, input, run, look),
  );

  const folders = () => projectFolders(late.harness(), late.root(), context);
  const instances = createRunInstances(late.link, folders);

  const dependencies: SplitDependencies = {
    ...late,
    peers: peersOf(late.link),
    readSettings,
    projectFolders: folders,
    forgetAnswers: instances.forget,
    checkModel: (model) => chosenAgentSettings(modelState, model),
    agentFor: (model) => chosenAgentSettings(modelState, model),
    startChat,
    watch: (tx, stored, input) => ensureTask(tx, stored, runReportTask, input),
  };

  const moving: MoveDependencies = {
    ...dependencies,
    self: selfOf(late.link),
    landing: landingOf(options),
    ...(options.moveWaitMs === undefined ? {} : { moveWaitMs: options.moveWaitMs }),
  };

  const peerRuns = createReceiver(options, dependencies);

  return {
    runReportTask,
    cloneTask: peerRuns.cloneTask,
    tools: createOrchestrationTools(moving),
    peerRuns,
    actions: { ...splitActions(dependencies, moving), runInstances: instances.answer },
  };
};

export type Orchestration = ReturnType<typeof createOrchestration>;
