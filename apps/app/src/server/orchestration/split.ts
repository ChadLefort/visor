import { randomUUID } from 'node:crypto';

import { AgentDoc } from '@earendil-works/pi-durable';
import type { Conversation, ConversationId, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { vmAt } from '@visor/shared/link/vm-address';
import type { AgentSettings, ModelChoice } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { runsInVm } from '@visor/shared/vms/vm-models';
import type { EditSplit, SplitLine } from '@visor/shared/workflow/orchestration';
import { chatRunWorkflows } from '@visor/shared/workflow/orchestration';
import {
  findStage,
  RESEARCH_ONLY_WORKFLOW,
  runStages,
  startingWorkflow,
  storedWorkflowId,
  workflowLookup,
} from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';

import { projectWorkflowOf } from '~/server/chats/projects';
import { inheritedBy } from '~/server/chats/start-chat-tool';
import type { StartChat } from '~/server/chats/start-chat-tool';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { inheritedRuntime } from '~/server/vms/project-runtime';
import { ItemDoc, requireItem, WORKFLOW_ENTRY } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';
import { itemWorkflow } from '~/server/workflow/item-workflow';
import { readWords } from '~/server/workflow/owners-word';
import { moveItemToStage, stageInstructions, workflowContext } from '~/server/workflow/transitions';

import { chatRunPlan, chatStartedMessage, runPublishes, stopsAfterOf } from './chat-runs';
import { noteRuns, publicSplit, runKey, SplitDoc } from './documents';
import type { StoredRun } from './documents';
import { instanceRefusal } from './instance-refusal';
import { checkLines } from './lines';
import { isRemote, placedOn, startRemote } from './remote-runs';
import type { Peers } from './remote-runs';
import { askInstance } from './run-instances';
import type { Sending } from './sending';
import { branchStem } from './stem';

export type RunWatchInput = {
  orchestrator: string;
  run: string;
  title: string;
  chat?: true;
  instance?: string;
};

export type SplitDependencies = FeatureContext & {
  peers: Peers;
  engine: () => Engine;
  readSettings: () => Promise<SettingsValues>;
  projectDirectories: () => Promise<string[]>;
  checkModel: (model: ModelChoice) => Promise<unknown>;
  agentFor: (model: ModelChoice) => Promise<AgentSettings>;
  startChat: StartChat;
  forgetAnswers?: (repository: string) => void;
  watch: (tx: Tx, stored: string | undefined, input: RunWatchInput) => Promise<string | undefined>;
  sending: Sending;
};

const logger = getLogger(['visor', 'orchestration']);

const stale = (message: string) => new RequestError('stale', message);

export const readOrchestrator = async (
  { harness, context }: Pick<FeatureContext, 'harness' | 'context'>,
  conversation: Conversation,
) => {
  const [stored, split] = await Promise.all([
    harness().snapshot(ItemDoc, conversation.id, context),
    harness().snapshot(SplitDoc, conversation.id, context),
  ]);

  return { item: stored?.item, split };
};

export const orchestratorOf = async (dependencies: SplitDependencies, key: string) => {
  const conversation = await dependencies.engine().conversationFor(key);
  const { item, split } = await readOrchestrator(dependencies, conversation);

  if (!item) throw new RequestError('not-found', 'Ticket not found.');

  return { conversation, item, split };
};

export const readSplit = async (dependencies: SplitDependencies, key: string) => {
  const { split } = await orchestratorOf(dependencies, key);

  return split
    ? publicSplit(split, chatRunWorkflows(await dependencies.readSettings()))
    : undefined;
};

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
      projects: await dependencies.projectDirectories(),
      checkModel: dependencies.checkModel,
      peers: dependencies.peers,
      ...(item.sourceRepo ? { repository: item.sourceRepo } : {}),
    },
    used,
  );

export const editSplit = async (dependencies: SplitDependencies, key: string, input: EditSplit) => {
  const { conversation, item, split: stored } = await orchestratorOf(dependencies, key);

  await checkSplitLines(dependencies, item, input.lines, stored?.used ?? []);

  await conversation.commit(async (tx) => {
    const split = await tx.doc(SplitDoc, conversation.id);

    if (!split.proposal) throw stale('This split has no parts waiting to start.');

    split.proposal = { lines: structuredClone(input.lines) };
  }, dependencies.context);

  return readSplit(dependencies, key);
};

const lineRun = (
  item: StoredItem,
  line: SplitLine,
  project: string | undefined,
  stem: string | undefined,
): StoredRun => ({
  key: runKey(item.key, line.id, Boolean(line.chat)),
  line: line.id,
  title: line.title,
  brief: line.brief,
  state: 'working',
  ...(project ? { project } : {}),
  ...(line.model ? { model: { ...line.model } } : {}),
  ...(line.chat ? { chat: true as const } : {}),
  ...(stem ? { stem } : {}),
});

type Planning = { item: StoredItem; stem: string | undefined; chat: boolean };

// The workflow a line here follows, as work stores it. A part with no project and no workflow of
// its own follows the one that split, which changes no files when it has no project either; a chat
// has none, so its part with no project follows Research only.
const lineWorkflow = async (
  dependencies: SplitDependencies,
  settings: SettingsValues,
  { item, chat }: Planning,
  line: SplitLine,
  project: string | undefined,
) => {
  if (line.chat) return undefined;

  if (line.workflow) return storedWorkflowId(settings, line.workflow);

  if (!project) {
    return storedWorkflowId(
      settings,
      item.workflow ?? (chat ? RESEARCH_ONLY_WORKFLOW.id : undefined),
    );
  }

  return startingWorkflow(settings, {
    projectWorkflow: await projectWorkflowOf(
      dependencies.harness(),
      dependencies.root(),
      dependencies.context,
      project,
    ),
  });
};

// What a line's run is: its project, workflow and model, settled once so a retry starts the same.
const plannedRun = async (
  dependencies: SplitDependencies,
  settings: SettingsValues,
  planning: Planning,
  line: SplitLine,
): Promise<StoredRun> => {
  const { item, stem } = planning;
  const project = line.project ?? item.sourceRepo;

  // On another instance a workflow id is only a hint, which that instance follows if it has it.
  if (line.instance) {
    return {
      ...lineRun(item, line, project, stem),
      attempt: randomUUID(),
      ...(line.workflow && !line.chat ? { workflow: line.workflow } : {}),
      instance: {
        url: line.instance,
        name: dependencies.peers.other(line.instance)?.name ?? line.instance,
      },
    };
  }

  const workflow = await lineWorkflow(dependencies, settings, planning, line, project);

  // A chat's run stops where its line says, on the workflow it follows. One with no project does
  // only the first stage, as work with no repository does.
  const stopsAfter =
    planning.chat && !line.chat
      ? stopsAfterOf(chatRunWorkflows(settings)(workflow), line, Boolean(project))
      : undefined;

  return {
    ...lineRun(item, line, project, stem),
    ...(workflow ? { workflow } : {}),
    ...(stopsAfter ? { stopsAfter } : {}),
  };
};

// Why a line can't start on its instance now, as the card says beside it; nothing when it can, or
// when that instance can't tell, which it then says itself.
const unready = async (dependencies: SplitDependencies, item: StoredItem, line: SplitLine) => {
  const { peers } = dependencies;
  const project = line.project ?? item.sourceRepo;
  const repository = line.instance && project ? await peers.identity(project) : undefined;

  if (!line.instance || !repository) return undefined;

  dependencies.forgetAnswers?.(repository);

  const member = { url: line.instance, name: peers.other(line.instance)?.name ?? line.instance };

  return instanceRefusal(await askInstance(peers.repository, member, repository), repository);
};

// Start starts every line or none, so a line its instance can't take refuses it before anything.
const refuseUnready = async (
  dependencies: SplitDependencies,
  item: StoredItem,
  lines: readonly SplitLine[],
) => {
  const reasons = await Promise.all(lines.map((line) => unready(dependencies, item, line)));
  const reason = reasons.find(Boolean);

  if (reason) throw new RequestError('invalid-request', reason);
};

const lineIdsOf = (lines: readonly SplitLine[]) => lines.map((line) => line.id).join('\n');

const changed = () =>
  stale('The parts changed since you last looked at them. Look again, then press Start.');

// Moves the proposal's lines into the runs. A Start that another one beat to it finds no proposal
// and starts nothing new; one past the stages that start runs is refused.
const recordRuns = async (
  dependencies: SplitDependencies,
  { conversation, item, split: stored }: Awaited<ReturnType<typeof orchestratorOf>>,
  sent?: readonly SplitLine[],
) => {
  const proposal = stored?.proposal;

  if (!proposal) return;

  // The owner starts the parts they looked at: another proposal since then is theirs to see first.
  if (sent && lineIdsOf(sent) !== lineIdsOf(proposal.lines)) throw changed();

  if (sent) {
    await checkSplitLines(dependencies, item, sent, stored.used);
    await refuseUnready(dependencies, item, sent);
  }

  const lines = sent ?? proposal.lines;
  const settings = await dependencies.readSettings();
  const workflowOf = workflowLookup(settings);
  // Named once, as its first runs start; a split under way before stems keeps its key.
  const stem = stored.stem ?? (stored.runs.length ? undefined : branchStem(item));
  const chat = stored.mode === 'chat';

  const runs = await Promise.all(
    lines.map((line) => plannedRun(dependencies, settings, { item, stem, chat }, line)),
  );

  await conversation.commit(async (tx) => {
    const current = await requireItem(tx, conversation.id);
    const split = await tx.doc(SplitDoc, conversation.id);

    if (!split.proposal) return;

    // Changed since it was read: this Start starts what the owner sees now.
    if (lineIdsOf(split.proposal.lines) !== lineIdsOf(lines)) throw changed();

    const kind = findStage(itemWorkflow(workflowOf, current), current.stage)?.kind;

    // A chat starts runs whenever the owner says; staged work only from its split lane.
    if (split.mode !== 'chat' && kind !== 'split' && kind !== 'runs') {
      throw stale('This work is past the stages that start runs.');
    }

    split.runs.push(...structuredClone(runs));
    split.used.push(...runs.map((run) => run.line));

    if (stem) split.stem = stem;

    delete split.proposal;
  }, dependencies.context);
};

export const checkStops = async (
  dependencies: SplitDependencies,
  item: StoredItem,
  lines: readonly SplitLine[],
) => {
  const settings = await dependencies.readSettings();

  await Promise.all(
    lines.map((line) =>
      plannedRun(dependencies, settings, { item, stem: undefined, chat: true }, line),
    ),
  );
};

/**
 * Records one more run of a chat's split from a line Visor made, like Combine's, for
 * `startRecorded` to start. A line already recorded is left be.
 */
export const recordLine = async (dependencies: SplitDependencies, key: string, line: SplitLine) => {
  const { conversation, item, split: stored } = await orchestratorOf(dependencies, key);
  const settings = await dependencies.readSettings();

  const run = await plannedRun(
    dependencies,
    settings,
    { item, stem: stored?.stem, chat: true },
    line,
  );

  await conversation.commit(async (tx) => {
    const split = await tx.doc(SplitDoc, conversation.id);

    if (split.used.includes(line.id)) return;

    split.runs.push(structuredClone(run));
    split.used.push(line.id);
  }, dependencies.context);
};

const runsThere = ({ instance }: StoredRun, model: { provider: string }) =>
  !instance || !vmAt(instance.url) || runsInVm(model);

export const modelOf = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  run: StoredRun,
) => {
  if (run.model) return run.model;

  const agent = await dependencies
    .harness()
    .snapshot(AgentDoc, conversation.id, dependencies.context);

  if (!agent?.model || !runsThere(run, agent.model)) return undefined;

  return {
    provider: agent.model.provider,
    modelId: agent.model.modelId,
    ...(agent.thinkingLevel ? { thinkingLevel: agent.thinkingLevel } : {}),
  };
};

const admitStaged = async (
  dependencies: SplitDependencies,
  item: StoredItem,
  run: StoredRun,
  model: ModelChoice | undefined,
  workflow: WorkflowConfig,
  carry?: string,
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
      plan: run.stopsAfter
        ? chatRunPlan(workflow, run.stopsAfter)
        : runStages(workflow).map((stage) => stage.id),
      ...(runPublishes(workflow, run) ? { publishes: true as const } : {}),
      ...(carry ? { carry } : {}),
      mode: 'auto',
      runOf: { key: item.key, summary: item.summary, ...(run.stem ? { stem: run.stem } : {}) },
      origin: 'agent',
      ...inheritedBy(item),
      ...inheritedRuntime(item, run.project),
      ...(model ? { agent: await dependencies.agentFor(model) } : {}),
    },
    item.owner,
  );

const RUN_CHAT_ASIDE = (item: StoredItem, run: StoredRun) =>
  `This chat is one part of ${item.key}: ${item.summary}, which split its work into parts that run at the same time. Your answers go back to that conversation as reports. If you make a branch, name it \`${run.stem ?? item.key}-\` followed by a short slug for your part, so no two parts pick the same branch.`;

const admitChat = async (
  dependencies: SplitDependencies,
  item: StoredItem,
  run: StoredRun,
  model: ModelChoice | undefined,
  carry?: string,
) => {
  await dependencies.startChat(
    {
      content: run.brief ?? run.title,
      asides: [
        carry
          ? `This chat carries on one part of ${item.key}: ${item.summary}, from the branch \`${carry}\`, where an earlier run of it left its work. Call \`prepare_workspace\` with exactly that branch and build on it. Your answers go back to that conversation as reports.`
          : RUN_CHAT_ASIDE(item, run),
      ],
      mode: run.project ? 'worktree' : 'folder',
      ...(run.project ? { folder: run.project } : {}),
    },
    { ...inheritedBy(item), ...inheritedRuntime(item, run.project) },
    model,
    run.key,
  );

  const conversation = await dependencies.engine().conversationFor(run.key);

  // A chat takes its first line for a title, which for a run is its brief; it goes by its part's.
  await conversation.commit(async (tx) => {
    const started = await requireItem(tx, conversation.id);

    started.runOf = {
      key: item.key,
      summary: item.summary,
      ...(run.stem ? { stem: run.stem } : {}),
    };
    started.summary = run.title;
  }, dependencies.context);
};

export const ownersWordIn = (
  { context }: Pick<SplitDependencies, 'context'>,
  conversation: Conversation,
) =>
  conversation.commit(
    async (tx) => (await readWords(tx, await requireItem(tx, conversation.id))).owner,
    context,
  );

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
  const model = await modelOf(dependencies, conversation, run);

  if (isRemote(run)) {
    const word = await ownersWordIn(dependencies, conversation);
    const answer = await startRemote(dependencies.peers, item, run, { model, word });

    if (answer.kind === 'answered') admitted.remote[run.key] = answer;
    else admitted[answer.kind === 'refused' ? 'failed' : 'away'][run.key] = answer.reason;

    return;
  }

  await admitHere(dependencies, conversation, item, run);
};

export const admitHere = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  item: StoredItem,
  run: StoredRun,
  carry?: string,
) => {
  const model = await modelOf(dependencies, conversation, run);

  if (run.chat) return admitChat(dependencies, item, run, model, carry);

  // With the split lane put in whether Orchestrator is on or not, so a run that came here from
  // another instance, with no stage of its own to stop after, still gets the stages runs do.
  const workflowOf = chatRunWorkflows(await dependencies.readSettings());

  return admitStaged(dependencies, item, run, model, workflowOf(run.workflow), carry);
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

export const watchInput = (item: StoredItem, run: StoredRun): RunWatchInput => ({
  orchestrator: item.key,
  run: run.key,
  title: run.title,
  ...(run.chat ? { chat: true as const } : {}),
  ...(run.instance ? { instance: run.instance.url } : {}),
});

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

  moveItemToStage(item, next ?? item.stage, now);

  return next !== undefined;
};

const noteAdmitted = (run: StoredRun, admitted: Admitted) => {
  const reason = admitted.failed[run.key] ?? admitted.away[run.key];

  if (admitted.failed[run.key]) run.state = 'failed';

  if (reason) run.note = reason;
  else delete run.note;

  const remote = admitted.remote[run.key];

  if (remote && run.instance) run.instance = placedOn(run.instance, remote);
};

const settleStart = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  admitted: Admitted,
  started: readonly string[],
) => {
  const workflowOf = workflowLookup(await dependencies.readSettings());

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);
    const words = await readWords(tx, item);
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

    const began =
      running.length > 0 &&
      findStage(workflow, item.stage)?.kind === 'split' &&
      leaveSplitStage(item, running.length);

    // What the owner said before runs started doesn't move one: moving needs their word since.
    if (running.length) words.spend();

    const titled = (keys: Record<string, string>) =>
      batch.filter((run) => keys[run.key]).map((run) => `"${run.title}": ${keys[run.key]}`);

    return {
      chat: split.mode === 'chat',
      began,
      stage: item.stage,
      workflow,
      titles: running.map((run) => run.title),
      failed: [...titled(admitted.failed), ...titled(admitted.away)],
    };
  }, dependencies.context);
};

type Settled = Awaited<ReturnType<typeof settleStart>>;

const startedMessage = ({ stage, workflow, titles, failed }: Settled) =>
  [
    `The owner started the split: ${titles.map((title) => `"${title}"`).join(', ')} ${titles.length === 1 ? 'is' : 'are'} running, each in a conversation of its own.`,
    failed.length
      ? `These couldn't start; say so to the owner:\n${failed.map((reason) => `- ${reason}`).join('\n')}`
      : undefined,
    "Each run reports here as it goes. Pass the owner's answers and steers to a run by calling `run` with `message`, and stop one by calling `run` with `stop`; `run` loads with tool_search.",
    stageInstructions(stage, workflow),
  ]
    .filter(Boolean)
    .join('\n\n');

// What the agent hears of the runs that started: a chat in its own words, staged work with the
// instructions of the stage it is in now. A stage that began with this Start puts up the council it
// names first, as any stage that begins does.
const startedInput = async (
  dependencies: SplitDependencies,
  id: ConversationId,
  settled: Settled,
) => {
  if (settled.chat) {
    return {
      content: chatStartedMessage(settled.titles, settled.failed),
      entry: { kind: WORKFLOW_ENTRY, data: {} },
    };
  }

  const content = startedMessage(settled);

  return {
    content: settled.began
      ? await dependencies
          .engine()
          .beginStage(id, findStage(settled.workflow, settled.stage), content)
      : content,
    entry: { kind: WORKFLOW_ENTRY, data: workflowContext(settled.stage) },
  };
};

/**
 * Starts the split's runs that haven't started. A retry after one that stopped halfway admits
 * nothing twice: each run's key comes from its line, a run is marked started only once its batch
 * is told to the agent, and that message goes in once for the batch.
 */
export const startRecorded = async (dependencies: SplitDependencies, key: string) => {
  const { conversation, item, split } = await orchestratorOf(dependencies, key);
  const batch = (split?.runs ?? []).filter((run) => !run.started && run.state !== 'failed');

  if (!batch.length) return readSplit(dependencies, key);

  const admitted = await admitRuns(dependencies, conversation, item, batch);
  // A run whose instance was away stays out, to start with the next Start.
  const started = batch.filter((run) => !admitted.away[run.key]).map((run) => run.key);
  const settled = await settleStart(dependencies, conversation, admitted, started);

  if (started.length) {
    await conversation.submit(
      {
        type: 'input',
        ...(await startedInput(dependencies, conversation.id, settled)),
        requestId: `split-start:${conversation.id}:${started.join(',')}`,
        whenBusy: 'followUp',
      },
      dependencies.context,
    );
  }

  await conversation.commit(async (tx) => {
    for (const run of (await tx.doc(SplitDoc, conversation.id)).runs) {
      if (started.includes(run.key)) run.started = true;
    }
  }, dependencies.context);

  return readSplit(dependencies, key);
};

export const startSplit = async (
  dependencies: SplitDependencies,
  key: string,
  lines?: readonly SplitLine[],
) => {
  await recordRuns(dependencies, await orchestratorOf(dependencies, key), lines);

  return startRecorded(dependencies, key);
};
