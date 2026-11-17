import { randomUUID } from 'node:crypto';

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
  workflowLookup,
} from '@visor/shared/workflow-config';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { projectWorkflowOf } from '@/server/chats/projects';
import { type ChatLimits, inheritedBy, type StartChat } from '@/server/chats/start-chat-tool';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { requireItem, type StoredItem, WORKFLOW_ENTRY } from '@/server/workflow/documents';
import type { Engine } from '@/server/workflow/engine';
import { itemWorkflow } from '@/server/workflow/item-workflow';
import { leaveStage, stageInstructions, workflowContext } from '@/server/workflow/transitions';

import { noteRuns, publicSplit, readStored, runKey, SplitDoc, type StoredRun } from './documents';
import { checkLines } from './lines';
import { isRemote, type Peers, placedOn, startRemote } from './remote-runs';

/** What a run's watcher is started with: the conversation that split, by its key, and the run's. */
export type RunWatchInput = { orchestrator: string; run: string };

export type SplitDependencies = FeatureContext & {
  /** The other linked instances, which runs may work on. */
  peers: Peers;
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

/** The conversation that split, by its key, with its item and split as last committed. */
export const orchestratorOf = async (
  dependencies: Pick<SplitDependencies, 'engine' | 'harness' | 'context'>,
  key: string,
) => {
  const conversation = await dependencies.engine().conversationFor(key);

  return { conversation, ...(await readStored(dependencies, conversation.id)) };
};

const ticketOf = async (dependencies: SplitDependencies, key: string) => {
  const found = await orchestratorOf(dependencies, key);

  if (!found.item) throw new RequestError('not-found', 'Ticket not found.');

  return { ...found, item: found.item };
};

/** The split as the owner sees it, or nothing for a conversation that hasn't split. */
export const readSplit = async (dependencies: SplitDependencies, key: string) => {
  const { split } = await ticketOf(dependencies, key);

  return split ? publicSplit(split) : undefined;
};

// The owner's lines, checked as the agent's are.
const checkSplitLines = async (
  dependencies: SplitDependencies,
  item: StoredItem,
  lines: readonly SplitLine[],
  used: readonly string[],
) =>
  checkLines(
    lines,
    {
      settings: await dependencies.readSettings(),
      projects: await dependencies.projectFolders(),
      checkModel: dependencies.checkModel,
      peers: dependencies.peers,
      ...(item.sourceRepo ? { repository: item.sourceRepo } : {}),
    },
    used,
  );

/** Replaces the lines waiting for Start, checked as the agent's are. */
export const editSplit = async (dependencies: SplitDependencies, key: string, input: EditSplit) => {
  const { conversation, item, split } = await ticketOf(dependencies, key);

  await checkSplitLines(dependencies, item, input.lines, split?.used ?? []);

  await conversation.commit(async (tx) => {
    const split = await tx.doc(SplitDoc, conversation.id);

    if (!split.proposal) throw stale('This split has no parts waiting to start.');

    split.proposal = { lines: structuredClone(input.lines) };
  }, dependencies.context);

  return readSplit(dependencies, key);
};

// What every run of a line is, wherever it runs.
const lineRun = (item: StoredItem, line: SplitLine, project: string | undefined): StoredRun => ({
  key: runKey(item.key, line.id, Boolean(line.chat)),
  line: line.id,
  title: line.title,
  brief: line.brief,
  state: 'working',
  ...(project ? { project } : {}),
  ...(line.model ? { model: { ...line.model } } : {}),
  ...(line.chat ? { chat: true as const } : {}),
});

// What a line's run is: its project, workflow and model, settled once so a retry starts the same.
const plannedRun = async (
  dependencies: SplitDependencies,
  settings: SettingsValues,
  item: StoredItem,
  line: SplitLine,
): Promise<StoredRun> => {
  const project = line.project ?? item.sourceRepo;

  // On another instance a workflow id is only a hint, which that instance follows if it has it.
  if (line.instance)
    return {
      ...lineRun(item, line, project),
      attempt: randomUUID(),
      ...(line.workflow && !line.chat ? { workflow: line.workflow } : {}),
      instance: {
        url: line.instance,
        name: dependencies.peers.other(line.instance)?.name ?? new URL(line.instance).host,
      },
    };

  // A part with no project and no workflow of its own follows the one that split, which changes
  // no files when it has no project either.
  const workflow = line.chat
    ? undefined
    : line.workflow
      ? storedWorkflowId(settings, line.workflow)
      : !project
        ? storedWorkflowId(settings, item.workflow)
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

  return { ...lineRun(item, line, project), ...(workflow ? { workflow } : {}) };
};

const lineIdsOf = (lines: readonly SplitLine[]) => lines.map((line) => line.id).join('\n');

const changed = () =>
  stale('The parts changed since you last looked at them. Look again, then press Start.');

// Moves the proposal's lines into the runs. A Start that another one beat to it finds no proposal
// and starts nothing new; one past the stages that start runs is refused.
const recordRuns = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  item: StoredItem,
  sent?: readonly SplitLine[],
) => {
  const { split: stored } = await readStored(dependencies, conversation.id);
  const proposal = stored?.proposal;

  if (!proposal) return;

  // The owner starts the parts they looked at: another proposal since then is theirs to see first.
  if (sent && lineIdsOf(sent) !== lineIdsOf(proposal.lines)) throw changed();

  if (sent) await checkSplitLines(dependencies, item, sent, stored.used);

  const lines = sent ?? proposal.lines;
  const settings = await dependencies.readSettings();
  const workflowOf = workflowLookup(settings);

  const runs = await Promise.all(
    lines.map((line) => plannedRun(dependencies, settings, item, line)),
  );

  await conversation.commit(async (tx) => {
    const current = await requireItem(tx, conversation.id);
    const split = await tx.doc(SplitDoc, conversation.id);

    if (!split.proposal) return;

    // Changed since it was read: this Start starts what the owner sees now.
    if (lineIdsOf(split.proposal.lines) !== lineIdsOf(lines)) throw changed();

    const kind = findStage(itemWorkflow(workflowOf, current), current.stage)?.kind;

    if (kind !== 'split' && kind !== 'runs')
      throw stale('This work is past the stages that start runs.');

    split.runs.push(...structuredClone(runs));
    split.used.push(...runs.map((run) => run.line));
    delete split.proposal;
  }, dependencies.context);
};

/** The model a run starts on: its line's, or the one the conversation that split is on now. */
export const modelOf = async (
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

/** A run as it starts on this instance, for a split here or on another linked instance. */
type RunStart = {
  key: string;
  title: string;
  brief: string;
  project?: string | undefined;
  model?: ModelChoice | undefined;
  runOf: NonNullable<StoredItem['runOf']>;
  limits: ChatLimits;
};

/** Admits a run as staged work through `plan`, carrying on from `carry` when it took one over. */
export const admitStagedRun = async (
  dependencies: Pick<SplitDependencies, 'engine' | 'agentFor'>,
  run: RunStart & { workflow?: string | undefined; plan: string[]; carry?: string | undefined },
  owner: OwnerPrincipal,
) =>
  dependencies.engine().admit(
    {
      key: run.key,
      source: 'local',
      kind: run.project ? 'coding' : 'general',
      summary: run.title,
      description: run.brief,
      ...(run.project ? { sourceRepo: run.project } : {}),
      ...(run.workflow ? { workflow: run.workflow } : {}),
      plan: run.plan,
      ...(run.carry ? { carry: run.carry } : {}),
      mode: 'auto',
      runOf: run.runOf,
      origin: 'agent',
      ...run.limits,
      ...(run.model ? { agent: await dependencies.agentFor(run.model) } : {}),
    },
    owner,
  );

/** Starts a run as a plain chat, told `aside` about the split it is part of. */
export const startRunChat = async (
  dependencies: Pick<SplitDependencies, 'engine' | 'startChat' | 'context'>,
  run: RunStart & { aside: string },
) => {
  await dependencies.startChat(
    {
      content: run.brief,
      asides: [run.aside],
      mode: run.project ? 'worktree' : 'folder',
      ...(run.project ? { folder: run.project } : {}),
    },
    run.limits,
    run.model,
    run.key,
  );

  const conversation = await dependencies.engine().conversationFor(run.key);

  await conversation.commit(async (tx) => {
    (await requireItem(tx, conversation.id)).runOf = run.runOf;
  }, dependencies.context);
};

const RUN_CHAT_ASIDE = (item: StoredItem) =>
  `This chat is one part of ${item.key}: ${item.summary}, which split its work into parts that run at the same time. Your answers go back to that conversation as reports. If you make a branch, name it \`${item.key}-\` followed by a short slug for your part, so no two parts pick the same branch.`;

const CARRY_ASIDE = (item: StoredItem, carry: string) =>
  `This chat carries on one part of ${item.key}: ${item.summary}, from the branch \`${carry}\`, where an earlier run of it left its work. Call \`prepare_workspace\` with exactly that branch and build on it. Your answers go back to that conversation as reports.`;

/** What came of admitting a batch: why runs failed, which instances were away, and remote keys. */
type Admitted = {
  failed: Record<string, string>;
  away: Record<string, string>;
  remote: Record<string, { key: string; path?: string }>;
};

const admitOne = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  item: StoredItem,
  run: StoredRun,
  admitted: Admitted,
) => {
  if (isRemote(run)) {
    const model = await modelOf(dependencies, conversation, run);
    const answer = await startRemote(dependencies.peers, item, run, model);

    if (answer.kind === 'answered') admitted.remote[run.key] = answer;
    else admitted[answer.kind === 'refused' ? 'failed' : 'away'][run.key] = answer.reason;

    return;
  }

  await admitHere(dependencies, conversation, item, run);
};

/** Starts a run on this instance, carrying on from a branch when it took over a moved one's work. */
export const admitHere = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  item: StoredItem,
  run: StoredRun,
  carry?: string,
) => {
  const start = {
    key: run.key,
    title: run.title,
    brief: run.brief ?? run.title,
    project: run.project,
    model: await modelOf(dependencies, conversation, run),
    runOf: { key: item.key, summary: item.summary },
    limits: inheritedBy(item),
  };

  if (run.chat)
    return startRunChat(dependencies, {
      ...start,
      aside: carry ? CARRY_ASIDE(item, carry) : RUN_CHAT_ASIDE(item),
    });

  const workflow = workflowLookup(await dependencies.readSettings())(run.workflow);

  return admitStagedRun(
    dependencies,
    {
      ...start,
      workflow: run.workflow,
      plan: runStages(workflow).map((stage) => stage.id),
      carry,
    },
    item.owner,
  );
};

// Admits each run of the batch. One that can't start is marked failed; one whose instance is away
// stays to start again. Admitting again is safe: a run's key finds its conversation, here or there.
const admitRuns = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  item: StoredItem,
  batch: readonly StoredRun[],
) => {
  const admitted: Admitted = { failed: {}, away: {}, remote: {} };

  for (const run of batch) {
    try {
      await admitOne(dependencies, conversation, item, run, admitted);
    } catch (error) {
      // The rest still start; the agent and the owner see this one failed.
      logger.warning('A run of a split could not start: {error}', { error });
      admitted.failed[run.key] = error instanceof Error ? error.message : 'It could not start.';
    }
  }

  return admitted;
};

/** The input a run's watcher starts with. */
export const watchInput = (item: StoredItem, run: StoredRun): RunWatchInput => ({
  orchestrator: item.key,
  run: run.key,
});

// The stage that waits for Start is done once runs start: the work moves on to the next one in its
// plan, which keeps track of them.
const leaveSplitStage = (item: StoredItem, started: number) => {
  const plan = item.stagePlan ?? [];

  leaveStage(
    item,
    {
      outcome: 'completed',
      summary: `The owner started ${started} run${started === 1 ? '' : 's'}.`,
    },
    plan[plan.indexOf(item.stage) + 1],
  );
};

// Notes what admitting found on a run: why it failed, that its instance was away, or its key there.
const noteAdmitted = (run: StoredRun, admitted: Admitted) => {
  const reason = admitted.failed[run.key] ?? admitted.away[run.key];

  if (admitted.failed[run.key]) run.state = 'failed';

  if (reason) run.note = reason;
  else delete run.note;

  const remote = admitted.remote[run.key];

  if (remote && run.instance) run.instance = placedOn(run.instance, remote);
};

// Watches each run that started, notes the rest, and moves the work out of the stage that waits
// for Start once any run started.
const settleStart = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  admitted: Admitted,
  started: readonly string[],
) => {
  const workflowOf = workflowLookup(await dependencies.readSettings());

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);
    const split = await tx.doc(SplitDoc, conversation.id);
    const batch = split.runs.filter((run) => started.includes(run.key) || admitted.away[run.key]);

    for (const run of batch) {
      noteAdmitted(run, admitted);

      if (!started.includes(run.key) || run.state === 'failed' || run.state === 'stopped') continue;

      const watcher = await dependencies.watch(tx, run.watcher, watchInput(item, run));

      if (watcher) run.watcher = watcher;
    }

    noteRuns(item, split.runs);

    const workflow = itemWorkflow(workflowOf, item);
    const running = batch.filter((run) => started.includes(run.key) && !admitted.failed[run.key]);

    if (running.length && findStage(workflow, item.stage)?.kind === 'split')
      leaveSplitStage(item, running.length);

    // What the owner said before runs started doesn't move one: moving needs their word since.
    if (running.length) delete item.ownerReplied;

    const titled = (keys: Record<string, string>) =>
      batch.filter((run) => keys[run.key]).map((run) => `"${run.title}": ${keys[run.key]}`);

    return {
      stage: item.stage,
      workflow,
      titles: running.map((run) => run.title),
      failed: [...titled(admitted.failed), ...titled(admitted.away)],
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
      ? `These couldn't start; say so to the owner:\n${failed.map((reason) => `- ${reason}`).join('\n')}`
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
export const startSplit = async (
  dependencies: SplitDependencies,
  key: string,
  lines?: readonly SplitLine[],
) => {
  const { conversation, item } = await ticketOf(dependencies, key);

  await recordRuns(dependencies, conversation, item, lines);

  const { split } = await readStored(dependencies, conversation.id);
  const batch = (split?.runs ?? []).filter((run) => !run.started && run.state !== 'failed');

  if (!batch.length) return readSplit(dependencies, key);

  const admitted = await admitRuns(dependencies, conversation, item, batch);
  // A run whose instance was away stays out, to start with the next Start.
  const started = batch.filter((run) => !admitted.away[run.key]).map((run) => run.key);
  const settled = await settleStart(dependencies, conversation, admitted, started);

  if (started.length)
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
