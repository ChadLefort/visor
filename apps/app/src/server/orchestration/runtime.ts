import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { EditSplit } from '@visor/shared/orchestration';
import { RequestError } from '@visor/shared/responses';
import { workflowLookup } from '@visor/shared/workflow-config';

import { projectFolders } from '@/server/chats/projects';
import { waitForIdleChat } from '@/server/chats/read-turn';
import type { StartChat } from '@/server/chats/start-chat-tool';
import { readTicketState } from '@/server/conversations/tickets';
import type { ApplicationModelState } from '@/server/models/application-models';
import { chosenAgentSettings } from '@/server/models/ticket-agent-settings';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { ensureTask } from '@/server/runtime/harness';
import { readTranscript } from '@/server/runtime/snapshot/snapshot';
import type { ReadSettings } from '@/server/settings/repository';
import type { Engine } from '@/server/workflow/engine';

import { createRunReportTask, type RunRead } from './run-report';
import { stopRun } from './runs';
import { editSplit, readSplit, type SplitDependencies, startSplit } from './split';
import { createOrchestrationTools } from './tools';

const context = BACKGROUND_CONTEXT;

type OrchestrationOptions = {
  late: FeatureContext & { engine: () => Engine };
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

/**
 * Splitting work into runs: the tools the splitting conversation uses, the owner's Start, edits and
 * Stop, and the watcher that brings each run's reports back.
 */
export const createOrchestration = ({
  late,
  modelState,
  readSettings,
  startChat,
  pollMs,
}: OrchestrationOptions) => {
  const runReportTask = createRunReportTask({
    readRun: runReader(late),
    waitForIdle: (...wait) => waitForIdleChat(late.engine(), ...wait),
    conversationFor: (key) => late.engine().conversationFor(key),
    readWorkflows: async () => workflowLookup(await readSettings()),
    ...(pollMs === undefined ? {} : { pollMs, idlePollMs: pollMs }),
  });

  const dependencies: SplitDependencies = {
    ...late,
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
    actions: {
      readSplit: (key: string) => readSplit(dependencies, key),
      editSplit: (key: string, input: EditSplit) => editSplit(dependencies, key, input),
      startSplit: (key: string) => startSplit(dependencies, key),
      stopRun: async (key: string, run: string) => {
        await stopRun(dependencies, key, run);

        return readSplit(dependencies, key);
      },
    },
  };
};

export type Orchestration = ReturnType<typeof createOrchestration>;
