import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { EditSplit, SplitLine } from '@visor/shared/orchestration';
import { RequestError } from '@visor/shared/responses';
import type { RunState } from '@visor/shared/types';
import { workflowLookup } from '@visor/shared/workflow-config';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { projectFolders } from '@/server/chats/projects';
import { waitForIdleChat } from '@/server/chats/read-turn';
import { checkoutOf, repositoryIdentity } from '@/server/chats/repository-identity';
import type { StartChat } from '@/server/chats/start-chat-tool';
import { readTicketState } from '@/server/conversations/tickets';
import type { LinkService } from '@/server/link/service';
import type { ApplicationModelState } from '@/server/models/application-models';
import { chosenAgentSettings } from '@/server/models/ticket-agent-settings';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { ensureTask } from '@/server/runtime/harness';
import { readTranscript } from '@/server/runtime/snapshot/snapshot';
import type { ReadSettings } from '@/server/settings/repository';
import { ItemDoc, requireItem } from '@/server/workflow/documents';
import type { Engine } from '@/server/workflow/engine';

import { SplitDoc } from './documents';
import { createPeerRuns } from './peer-runs';
import { landRemote } from './remote-landing';
import { lookRemote, type Peers } from './remote-runs';
import { createRunReportTask, type RunRead } from './run-report';
import { stopRun } from './runs';
import { editSplit, readSplit, type SplitDependencies, startSplit } from './split';
import { createOrchestrationTools } from './tools';

const context = BACKGROUND_CONTEXT;

type OrchestrationOptions = {
  late: FeatureContext & { engine: () => Engine; link: () => LinkService };
  /** Who runs other instances start here work for. */
  owner?: OwnerPrincipal;
  modelState: ApplicationModelState;
  readSettings: ReadSettings;
  startChat: StartChat;
  /** How long a run's watcher waits between looks, which tests shorten. */
  pollMs?: number;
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

// The other linked instances, as a split reaches them.
const peersOf = (link: () => LinkService): Peers => ({
  other: (name) => {
    const found = link().other(name);

    return found && { url: found.url, name: found.name };
  },
  ask: (url, request) => link().askRun(url, request),
  identity: repositoryIdentity,
});

// Tells a run here where it stands as a run, for its own row in the lists.
const runStateNoter =
  (late: OrchestrationOptions['late']) => async (key: string, state: RunState) => {
    const conversation = await late.engine().conversationFor(key);

    await conversation.commit(async (tx) => {
      const item = await requireItem(tx, conversation.id);

      if (item.runOf && item.runOf.state !== state) item.runOf.state = state;
    }, context);
  };

/**
 * Splitting work into runs: the tools the splitting conversation uses, the owner's Start, edits and
 * Stop, the watcher that brings each run's reports back, and the runs other instances start here.
 */
export const createOrchestration = ({
  late,
  modelState,
  readSettings,
  startChat,
  pollMs,
  owner,
}: OrchestrationOptions) => {
  const peers = peersOf(late.link);

  const runReportTask = createRunReportTask({
    readRun: runReader(late),
    lookRemote: (input) => lookRemote(peers, input),
    landRemote: (input, look) =>
      landRemote(
        {
          harness: late.harness,
          conversationFor: (key) => late.engine().conversationFor(key),
          context,
          identity: repositoryIdentity,
          fetchBundle: (url, request, dest) => late.link().fetchRunBundle(url, request, dest),
        },
        input,
        look,
      ),
    noteRunState: runStateNoter(late),
    stored: async (orchestrator, key) => {
      const harness = late.harness();
      const item = (await harness.snapshot(ItemDoc, orchestrator.id, context))?.item;
      const split = await harness.snapshot(SplitDoc, orchestrator.id, context);
      const run = split?.runs.find((each) => each.key === key);

      return { ...(item ? { item } : {}), ...(run ? { run } : {}) };
    },
    waitForIdle: (...wait) => waitForIdleChat(late.engine(), ...wait),
    conversationFor: (key) => late.engine().conversationFor(key),
    readWorkflows: async () => workflowLookup(await readSettings()),
    ...(pollMs === undefined ? {} : { pollMs, idlePollMs: pollMs }),
  });

  const dependencies: SplitDependencies = {
    ...late,
    peers,
    readSettings,
    projectFolders: () => projectFolders(late.harness(), late.root(), context),
    checkModel: (model) => chosenAgentSettings(modelState, model),
    agentFor: (model) => chosenAgentSettings(modelState, model),
    startChat,
    watch: (tx, stored, input) => ensureTask(tx, stored, runReportTask, input),
  };

  return {
    runReportTask,
    tools: createOrchestrationTools(dependencies),
    peerRuns: createPeerRuns({
      ...dependencies,
      caller: (headers) => late.link().caller(headers),
      projectFor: async (repository) =>
        checkoutOf(await projectFolders(late.harness(), late.root(), context), repository),
      readRun: runReader(late),
      ...(owner ? { owner } : {}),
    }),
    actions: {
      readSplit: (key: string) => readSplit(dependencies, key),
      editSplit: (key: string, input: EditSplit) => editSplit(dependencies, key, input),
      startSplit: (key: string, lines?: readonly SplitLine[]) =>
        startSplit(dependencies, key, lines),
      stopRun: async (key: string, run: string) => {
        await stopRun(dependencies, key, run);

        return readSplit(dependencies, key);
      },
    },
  };
};

export type Orchestration = ReturnType<typeof createOrchestration>;
