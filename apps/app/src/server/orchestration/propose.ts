import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { isChat } from '@visor/shared/chats/ticket';
import { parseModelReference } from '@visor/shared/models/model-options';
import type { SettingsValues } from '@visor/shared/settings/settings';
import type { SplitLine } from '@visor/shared/workflow/orchestration';
import { findStage, workflowLookup } from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';

import { ItemDoc, requireItem } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { itemWorkflow } from '~/server/workflow/item-workflow';

import { SplitDoc } from './documents';
import { checkLines, lineIds, parseLines } from './lines';
import type { MoveDependencies } from './move';
import type { Peers } from './remote-runs';
import { checkStops } from './split';

const MODEL_FORMAT =
  'Name a model as provider/model or provider/model:level, like anthropic/claude-opus-5-6:high.';

// Who may split: not a run or anything Visor started, which would split without the owner, and not
// a sandboxed conversation, which can't prepare the worktrees runs need. A chat starts runs
// whenever the owner asks; staged work, with Orchestrator on, proposes in the stage that waits for
// Start, or adds runs in the one that started them.
const proposalRefusal = (
  item: StoredItem,
  workflow: WorkflowConfig,
  settings: Pick<SettingsValues, 'orchestrator'>,
) => {
  if (item.runOf || item.origin === 'agent') {
    return "A run, or a chat Visor started, can't split its work. Say in your answer how it could come apart.";
  }

  if (item.sandboxed) {
    return "A sandboxed conversation can't split its work: each run needs a worktree of its own.";
  }

  // Its runs would work in the project without the review's limits.
  if (item.readOnly) return "A memory review only reads, so it can't split its work.";

  if (isChat(item)) return undefined;

  if (!settings.orchestrator) {
    return 'Only a chat starts runs while Orchestrator is off. Say in your answer how the work could come apart.';
  }

  const kind = findStage(workflow, item.stage)?.kind;

  return kind === 'split' || kind === 'runs'
    ? undefined
    : 'Staged work splits at its first stage, by reporting it with `split: true` when its instructions offer that.';
};

export type PartArgs = {
  title: string;
  brief: string;
  project?: string;
  chat?: boolean;
  workflow?: string;
  model?: string;
  instance?: string;
  stopsAfter?: string;
};

const modelOf = (token: string | undefined) => {
  if (token === undefined) return undefined;

  const model = parseModelReference(token);

  if (!model) throw new Error(MODEL_FORMAT);

  return model;
};

// Another linked instance by the name or address the agent gave; never this one.
const instanceOf = (peers: Peers, name: string | undefined) => {
  if (name === undefined) return undefined;

  const found = peers.other(name);

  if (!found) {
    throw new Error(
      `${name} isn't another linked instance. Leave \`instance\` out to run the part here.`,
    );
  }

  return found.url;
};

const linesOf = (peers: Peers, args: readonly PartArgs[], used: readonly string[]): SplitLine[] => {
  const ids = lineIds(
    args.map((line) => line.title),
    used,
  );

  return parseLines(
    args.map(({ chat, model, workflow, instance, stopsAfter, ...line }, index) => ({
      ...line,
      id: ids[index],
      ...(stopsAfter && !chat && !instance ? { stopsAfter } : {}),
      ...(instance ? { instance: instanceOf(peers, instance) } : {}),
      ...(chat ? { chat: true } : {}),
      ...(workflow && !chat ? { workflow } : {}),
      ...(model ? { model: modelOf(model) } : {}),
    })),
  );
};

const readyToPropose = async (
  dependencies: MoveDependencies,
  api: ToolExecutionApi,
  lines: readonly SplitLine[],
  context: Context,
) => {
  const item = (await api.snapshot(ItemDoc, api.conversationId, context))?.item;

  if (!item) throw new Error('Only a conversation Visor tracks can split its work.');

  const settings = await dependencies.readSettings();
  const refused = proposalRefusal(item, itemWorkflow(workflowLookup(settings), item), settings);

  if (refused) throw new Error(refused);

  if (isChat(item)) await checkStops(dependencies, item, lines);

  return item;
};

const proposedText = (lines: readonly SplitLine[], chat: boolean) =>
  `Proposed ${lines.length} ${chat ? 'run' : 'part'}${lines.length === 1 ? '' : 's'}: ${lines.map((line) => `"${line.title}"`).join(', ')}. Nothing starts until the owner presses Start, and they may change ${chat ? 'the runs' : 'the parts'} first. Stop here.`;

/**
 * Proposes how the work comes apart. Nothing starts: the owner edits the lines and presses Start,
 * so the turn ends here, as a question to the owner does.
 */
export const proposeSplit = async (
  dependencies: MoveDependencies,
  api: ToolExecutionApi,
  parts: readonly PartArgs[],
  context: Context,
) => {
  const { used = [] } = (await api.snapshot(SplitDoc, api.conversationId, context)) ?? {};
  const lines = linesOf(dependencies.peers, parts, used);
  const item = await readyToPropose(dependencies, api, lines, context);

  await checkLines(
    lines,
    {
      settings: await dependencies.readSettings(),
      projects: await dependencies.projectDirectories(),
      checkModel: dependencies.checkModel,
      peers: dependencies.peers,
      repository: item.sourceRepo,
    },
    used,
  );
  await api.commit(async (tx) => {
    await requireItem(tx, api.conversationId);

    const split = await tx.doc(SplitDoc, api.conversationId);

    split.proposal = { lines };

    if (isChat(item)) split.mode = 'chat';
    else delete split.mode;
  }, context);

  return proposedText(lines, isChat(item));
};
