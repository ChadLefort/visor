import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { RunState } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import { runWorkflows, THIS_INSTANCE } from '@visor/shared/workflow/orchestration';
import type { CombineRuns, EditSplit, SplitLine } from '@visor/shared/workflow/orchestration';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { InstanceRoute } from '~/server/chats/instance-route';
import { createProjectActions, projectDirectories } from '~/server/chats/projects';
import { idleChatWait } from '~/server/chats/read-turn';
import type { StartChat } from '~/server/chats/start-chat-tool';
import { readIdle, readOwnerWait, readTicketState } from '~/server/conversations/tickets';
import type { DirectoryRules } from '~/server/directories/owner-directories';
import { checkoutOf, repositoryIdentity } from '~/server/git/repository-identity';
import type { LinkService } from '~/server/link/service';
import type { ApplicationModelState } from '~/server/models/application-models';
import { chosenAgentSettings } from '~/server/models/ticket-agent-settings';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { ensureTask } from '~/server/runtime/harness';
import { readTranscript } from '~/server/runtime/snapshot/snapshot';
import type { ReadSettings } from '~/server/settings/repository';
import { requireModelForVm } from '~/server/vm-models/offers';
import { ItemDoc, requireItem } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';

import { carryOnRun } from './carry-on';
import type { CloneRepository } from './clone';
import { combineRuns } from './combine';
import { SplitDoc } from './documents';
import type { StoredRun } from './documents';
import { createExecWatchTask } from './exec';
import { finishMove, moveRun } from './move';
import type { MoveDependencies } from './move';
import { createPeerRuns } from './peer-runs';
import { landRemote } from './remote-landing';
import type { LandingDependencies } from './remote-landing';
import { lookRemote, peersOf } from './remote-runs';
import { createRunInstances } from './run-instances';
import { createRunNews } from './run-news';
import type { NewsSources, RunNews } from './run-news';
import { createRunReportTask } from './run-report';
import type { MoveOutcome, RunLook, RunRead } from './run-report';
import { stopRun } from './runs';
import { createSending } from './sending';
import type { Sending } from './sending';
import { editSplit, readSplit, startSplit } from './split';
import type { RunWatchInput, SplitDependencies } from './split';
import { createRunTools } from './tools';

const context = BACKGROUND_CONTEXT;

export type OrchestrationTimings = {
  pollMs?: number;
  moveWaitMs?: number;
  execMinuteMs?: number;
  vmRetryMs?: number;
};

type OrchestrationOptions = {
  late: FeatureContext & {
    engine: () => Engine;
    link: () => LinkService;
    removeChat: (key: string) => Promise<unknown>;
    vmVisors: NewsSources['vmVisors'];
  };
  route: InstanceRoute;
  inVm: boolean;
  owner?: OwnerPrincipal;
  modelState: ApplicationModelState;
  readSettings: ReadSettings;
  startChat: StartChat;
  timings?: OrchestrationTimings;
  directoryRules: () => DirectoryRules;
  clone: CloneRepository;
  temp: string;
};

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
        busy: !(await readIdle(tx, conversation.id)).primary,
        waits: await readOwnerWait(tx, conversation.id),
      }),
      context,
    );
  };

const runStateNoter =
  (late: OrchestrationOptions['late']) => async (key: string, state: RunState) => {
    const conversation = await late.engine().conversationFor(key);

    await conversation.commit(async (tx) => {
      const item = await requireItem(tx, conversation.id);

      if (item.runOf && item.runOf.state !== state) item.runOf.state = state;
    }, context);
  };

const landingOf = ({ late, route, temp }: OrchestrationOptions): LandingDependencies => ({
  temp,
  harness: late.harness,
  conversationFor: (key) => late.engine().conversationFor(key),
  context,
  identity: repositoryIdentity,
  fetchBundle: route.fetchBundle,
});

const selfOf = (link: () => LinkService) => () => {
  const view = link().view();
  const self = view.linked ? view.members.find((member) => member.url === view.self) : undefined;

  return self ? { url: self.url, name: self.name } : { url: THIS_INSTANCE, name: 'this computer' };
};

const createWatcher = (
  options: OrchestrationOptions,
  newsOf: RunNews,
  isSending: Sending['has'],
  finish: (input: RunWatchInput, run: StoredRun, look: RunLook) => Promise<MoveOutcome>,
) => {
  const { late, readSettings, timings } = options;
  const peers = peersOf(options.route);

  return createRunReportTask({
    readRun: runReader(late),
    lookRemote: (input) => lookRemote(peers, input),
    newsOf,
    landRemote: (input, look) => landRemote(landingOf(options), input, look),
    finishMove: finish,
    noteRunState: runStateNoter(late),
    isSending,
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
    waitForIdle: idleChatWait(late),
    conversationFor: (key) => late.engine().conversationFor(key),
    readWorkflows: async () => workflowLookup(await readSettings()),
    pollMs: timings?.pollMs,
    idlePollMs: timings?.pollMs,
  });
};

const createReceiver = (options: OrchestrationOptions, dependencies: SplitDependencies) => {
  const { late, owner, directoryRules, clone, temp, route, inVm } = options;
  const projects = createProjectActions({ ...late, removeChats: async () => {}, directoryRules });

  return createPeerRuns(
    {
      ...dependencies,
      projectFor: async (repository) =>
        checkoutOf(await projectDirectories(late.harness(), late.root(), context), repository),
      readRun: runReader(late),
      noteRunState: runStateNoter(late),
      fetchBundle: route.fetchBundle,
      inVm,
      removeConversation: (key) => late.removeChat(key),
      clone,
      directoryRules,
      temp,
      addProject: (path) => projects.addProject({ path }),
      ...(owner ? { owner } : {}),
    },
    options.timings?.execMinuteMs,
  );
};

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
  const { late, modelState, readSettings, startChat, route } = options;

  // The watcher only finishes a move once a run is under way, long after `moving` is set below.
  const sending = createSending();

  const newsOf = createRunNews(late, options.timings?.pollMs);

  const runReportTask = createWatcher(options, newsOf, sending.has, (input, run, look) =>
    finishMove(moving, input, run, look),
  );

  const directories = () => projectDirectories(late.harness(), late.root(), context);
  const peers = peersOf(route);

  const instances = createRunInstances(() => late.link().view(), peers.repository, directories);

  const dependencies: SplitDependencies = {
    ...late,
    peers,
    readSettings,
    projectDirectories: directories,
    forgetAnswers: instances.forget,
    checkModel: (model) => chosenAgentSettings(modelState, model),
    requireModelForVm: (model) => requireModelForVm(modelState, model),
    agentFor: (model) => chosenAgentSettings(modelState, model),
    startChat,
    watch: (tx, stored, input) => ensureTask(tx, stored, runReportTask, input),
    sending,
  };

  const moving: MoveDependencies = {
    ...dependencies,
    self: selfOf(late.link),
    landing: landingOf(options),
    moveWaitMs: options.timings?.moveWaitMs,
  };

  const peerRuns = createReceiver(options, dependencies);

  const execWatchTask = createExecWatchTask({
    peers,
    newsOf,
    pollMs: options.timings?.pollMs,
  });

  const exec = { peers, temp: options.temp, task: execWatchTask };

  return {
    tasks: [runReportTask, peerRuns.cloneTask, peerRuns.execTask, execWatchTask],
    tools: createRunTools({ runs: moving, exec }),
    peerRuns,
    actions: {
      ...splitActions(dependencies, moving),
      runInstances: instances.answer,
      runWorkflows: async () => runWorkflows(await readSettings()),
    },
    instancesFor: instances.forRepository,
  };
};

export type Orchestration = ReturnType<typeof createOrchestration>;
