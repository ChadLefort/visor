import { AgentDoc, type Conversation, type Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { EditSplit, SplitLine } from '@visor/shared/orchestration';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';
import type { AgentSettings, ModelChoice } from '@visor/shared/types';
import {
  findStage,
  runStages,
  startingWorkflow,
  storedWorkflowId,
  type WorkflowConfig,
  workflowLookup,
} from '@visor/shared/workflow-config';

import { projectWorkflowOf } from '@/server/chats/projects';
import { inheritedBy, type StartChat } from '@/server/chats/start-chat-tool';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { ItemDoc, requireItem, type StoredItem, WORKFLOW_ENTRY } from '@/server/workflow/documents';
import type { Engine } from '@/server/workflow/engine';
import { stageInstructions, workflowContext } from '@/server/workflow/transitions';

import { publicSplit, runKey, SplitDoc, type StoredRun } from './documents';
import { checkLines } from './lines';

/** What a run's watcher is started with. */
export type RunWatchInput = { orchestrator: string; run: string; title: string; chat?: true };

export type SplitDependencies = FeatureContext & {
  engine: () => Engine;
  readSettings: () => Promise<SettingsValues>;
  projectFolders: () => Promise<string[]>;
  /** Refuses, in plain words, a model this instance can't run. */
  checkModel: (model: ModelChoice) => Promise<unknown>;
  /** A chosen model's settings here. */
  agentFor: (model: ModelChoice) => Promise<AgentSettings>;
  startChat: StartChat;
  /** Starts the run's watcher in the commit unless the stored one still goes, and gives its id. */
  watch: (tx: Tx, stored: string | undefined, input: RunWatchInput) => Promise<string | undefined>;
};

const logger = getLogger(['visor', 'orchestration']);

const stale = (message: string) => new WorkflowControlError('stale', message);

const orchestratorOf = async (dependencies: SplitDependencies, key: string) => {
  const conversation = await dependencies.engine().conversationFor(key);

  const item = (
    await dependencies.harness().snapshot(ItemDoc, conversation.id, dependencies.context)
  )?.item;

  if (!item) throw new RequestError('not-found', 'Ticket not found.');

  return { conversation, item };
};

/** The split as the owner sees it, or nothing for a conversation that hasn't split. */
export const readSplit = async (dependencies: SplitDependencies, key: string) => {
  const { conversation } = await orchestratorOf(dependencies, key);

  const split = await dependencies
    .harness()
    .snapshot(SplitDoc, conversation.id, dependencies.context);

  return split ? publicSplit(split) : undefined;
};

/** Replaces the lines waiting for Start, checked as the agent's are. */
export const editSplit = async (dependencies: SplitDependencies, key: string, input: EditSplit) => {
  const { conversation } = await orchestratorOf(dependencies, key);

  const stored = await dependencies
    .harness()
    .snapshot(SplitDoc, conversation.id, dependencies.context);

  await checkLines(
    input.lines,
    {
      settings: await dependencies.readSettings(),
      projects: await dependencies.projectFolders(),
      checkModel: dependencies.checkModel,
    },
    stored?.used ?? [],
  );

  await conversation.commit(async (tx) => {
    const split = await tx.doc(SplitDoc, conversation.id);

    if (!split.proposal) throw stale('This split has no parts waiting to start.');

    split.proposal = { lines: structuredClone(input.lines) };
  }, dependencies.context);

  return readSplit(dependencies, key);
};

// What a line's run is: its project, workflow and model, settled once so a retry starts the same.
const plannedRun = async (
  dependencies: SplitDependencies,
  settings: SettingsValues,
  item: StoredItem,
  line: SplitLine,
): Promise<StoredRun> => {
  const project = line.project ?? item.sourceRepo;

  const workflow = line.chat
    ? undefined
    : line.workflow
      ? storedWorkflowId(settings, line.workflow)
      : startingWorkflow(settings, {
          projectWorkflow:
            project &&
            (await projectWorkflowOf(
              dependencies.harness(),
              dependencies.root(),
              dependencies.context,
              project,
            )),
        });

  return {
    key: runKey(item.key, line.id, Boolean(line.chat)),
    line: line.id,
    title: line.title,
    brief: line.brief,
    state: 'working',
    ...(project ? { project } : {}),
    ...(workflow ? { workflow } : {}),
    ...(line.model ? { model: { ...line.model } } : {}),
    ...(line.chat ? { chat: true as const } : {}),
  };
};

// Moves the proposal's lines into the runs. A Start that another one beat to it finds no proposal
// and starts nothing new; one past the stages that start runs is refused.
const recordRuns = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  item: StoredItem,
) => {
  const proposal = (
    await dependencies.harness().snapshot(SplitDoc, conversation.id, dependencies.context)
  )?.proposal;

  if (!proposal) return;

  const settings = await dependencies.readSettings();
  const workflowOf = workflowLookup(settings);

  const runs = await Promise.all(
    proposal.lines.map((line) => plannedRun(dependencies, settings, item, line)),
  );

  await conversation.commit(async (tx) => {
    const current = await requireItem(tx, conversation.id);
    const split = await tx.doc(SplitDoc, conversation.id);

    if (!split.proposal) return;

    // Changed since it was read: this Start starts what the owner sees now.
    if (JSON.stringify(split.proposal) !== JSON.stringify(proposal))
      throw stale('The parts changed meanwhile. Look at them again, then press Start.');

    const kind = findStage(workflowOf(current.workflow), current.stage)?.kind;

    if (kind !== 'split' && kind !== 'runs')
      throw stale('This work is past the stages that start runs.');

    split.runs.push(...structuredClone(runs));
    split.used.push(...runs.map((run) => run.line));
    delete split.proposal;
  }, dependencies.context);
};

// The model a run starts on: its line's, or the one the conversation that split is on now.
const modelOf = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  run: StoredRun,
) => {
  if (run.model) return run.model;

  const agent = await dependencies
    .harness()
    .snapshot(AgentDoc, conversation.id, dependencies.context);

  return agent?.model
    ? {
        provider: agent.model.provider,
        modelId: agent.model.modelId,
        ...(agent.thinkingLevel ? { thinkingLevel: agent.thinkingLevel } : {}),
      }
    : undefined;
};

const admitStaged = async (
  dependencies: SplitDependencies,
  item: StoredItem,
  run: StoredRun,
  model: ModelChoice | undefined,
  workflow: WorkflowConfig,
) =>
  dependencies.engine().admit(
    {
      key: run.key,
      source: 'local',
      kind: run.project ? 'coding' : 'general',
      summary: run.title,
      description: run.brief ?? run.title,
      ...(run.project ? { sourceRepo: run.project } : {}),
      ...(run.workflow ? { workflow: run.workflow } : {}),
      plan: runStages(workflow).map((stage) => stage.id),
      mode: 'auto',
      runOf: { key: item.key, summary: item.summary },
      origin: 'agent',
      ...inheritedBy(item),
      ...(model ? { agent: await dependencies.agentFor(model) } : {}),
    },
    item.owner,
  );

const RUN_CHAT_ASIDE = (item: StoredItem) =>
  `This chat is one part of ${item.key}: ${item.summary}, which split its work into parts that run at the same time. Your answers go back to that conversation as reports. If you make a branch, name it \`${item.key}-\` followed by a short slug for your part, so no two parts pick the same branch.`;

const admitChat = async (
  dependencies: SplitDependencies,
  item: StoredItem,
  run: StoredRun,
  model: ModelChoice | undefined,
) => {
  await dependencies.startChat(
    {
      content: run.brief ?? run.title,
      asides: [RUN_CHAT_ASIDE(item)],
      mode: run.project ? 'worktree' : 'folder',
      ...(run.project ? { folder: run.project } : {}),
    },
    inheritedBy(item),
    model,
    run.key,
  );

  const conversation = await dependencies.engine().conversationFor(run.key);

  await conversation.commit(async (tx) => {
    (await requireItem(tx, conversation.id)).runOf = { key: item.key, summary: item.summary };
  }, dependencies.context);
};

// Admits each run of the batch; one that can't start is marked failed. Admitting again is safe:
// a run's key finds its conversation, and its first message goes in once.
const admitRuns = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  item: StoredItem,
  batch: readonly StoredRun[],
) => {
  const workflowOf = workflowLookup(await dependencies.readSettings());
  const failed: Record<string, true> = {};

  for (const run of batch) {
    if (run.state === 'failed') continue;

    try {
      const model = await modelOf(dependencies, conversation, run);

      if (run.chat) await admitChat(dependencies, item, run, model);
      else await admitStaged(dependencies, item, run, model, workflowOf(run.workflow));
    } catch (error) {
      // The rest still start; the agent and the owner see this one failed.
      logger.warning('A run of a split could not start: {error}', { error });
      failed[run.key] = true;
    }
  }

  return failed;
};

/** The input a run's watcher starts with. */
export const watchInput = (item: StoredItem, run: StoredRun): RunWatchInput => ({
  orchestrator: item.key,
  run: run.key,
  title: run.title,
  ...(run.chat ? { chat: true as const } : {}),
});

// The stage that waits for Start is done once runs start: the work moves on to the next one in its
// plan, which keeps track of them.
const leaveSplitStage = (item: StoredItem, started: number) => {
  const plan = item.stagePlan ?? [];
  const next = plan[plan.indexOf(item.stage) + 1];
  const now = new Date().toISOString();

  item.results.push({
    stage: item.stage,
    outcome: 'completed',
    summary: `The owner started ${started} run${started === 1 ? '' : 's'}.`,
    recordedAt: now,
  });

  if (next) item.stage = next;

  item.status = 'running';
  item.updatedAt = now;
  delete item.blocker;
};

// Watches each run of the batch, marks the ones that failed to start, and moves the work out of
// the stage that waits for Start.
const settleStart = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  failed: Record<string, true>,
  started: readonly string[],
) => {
  const workflowOf = workflowLookup(await dependencies.readSettings());

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    const batch = (await tx.doc(SplitDoc, conversation.id)).runs.filter((run) =>
      started.includes(run.key),
    );

    for (const run of batch) {
      if (failed[run.key]) run.state = 'failed';

      if (run.state === 'failed' || run.state === 'stopped') continue;

      const watcher = await dependencies.watch(tx, run.watcher, watchInput(item, run));

      if (watcher) run.watcher = watcher;
    }

    const workflow = workflowOf(item.workflow);

    if (findStage(workflow, item.stage)?.kind === 'split') leaveSplitStage(item, started.length);

    return {
      stage: item.stage,
      workflow,
      titles: batch.filter((run) => !failed[run.key]).map((run) => run.title),
      failed: batch.filter((run) => failed[run.key]).map((run) => run.title),
    };
  }, dependencies.context);
};

const startedMessage = ({
  stage,
  workflow,
  titles,
  failed,
}: Awaited<ReturnType<typeof settleStart>>) =>
  [
    `The owner started the split: ${titles.map((title) => `"${title}"`).join(', ')} ${titles.length === 1 ? 'is' : 'are'} running, each in a conversation of its own.`,
    failed.length
      ? `${failed.map((title) => `"${title}"`).join(', ')} couldn't start; say so to the owner.`
      : undefined,
    "Each run reports here as it goes. Pass the owner's answers and steers to a run with `message_run`, and stop one with `stop_run`; both load with tool_search.",
    stageInstructions(stage, workflow),
  ]
    .filter(Boolean)
    .join('\n\n');

/**
 * Starts the proposal's runs. A Start again, or a retry after one that stopped halfway, admits
 * nothing twice: each run's key comes from its line, a run is marked started only once its batch
 * is told to the agent, and that message goes in once for the batch.
 */
export const startSplit = async (dependencies: SplitDependencies, key: string) => {
  const { conversation, item } = await orchestratorOf(dependencies, key);

  await recordRuns(dependencies, conversation, item);

  const split = await dependencies
    .harness()
    .snapshot(SplitDoc, conversation.id, dependencies.context);

  const batch = (split?.runs ?? []).filter((run) => !run.started);

  if (!batch.length) return readSplit(dependencies, key);

  const started = batch.map((run) => run.key);
  const failed = await admitRuns(dependencies, conversation, item, batch);
  const settled = await settleStart(dependencies, conversation, failed, started);

  await conversation.submit(
    {
      type: 'input',
      content: startedMessage(settled),
      requestId: `split-start:${conversation.id}:${started.join(',')}`,
      whenBusy: 'followUp',
      entry: { kind: WORKFLOW_ENTRY, data: workflowContext(settled.stage) },
    },
    dependencies.context,
  );
  await conversation.commit(async (tx) => {
    for (const run of (await tx.doc(SplitDoc, conversation.id)).runs)
      if (started.includes(run.key)) run.started = true;
  }, dependencies.context);

  return readSplit(dependencies, key);
};
