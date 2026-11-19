import type { Context } from '@earendil-works/chord/context';
import { defineTool, type ToolExecutionApi } from '@earendil-works/pi-durable';
import { arr, bool, obj, opt, str } from '@earendil-works/pi-schema';
import {
  SPLIT_BRIEF_LIMIT,
  SPLIT_LINE_LIMIT,
  SPLIT_TITLE_LIMIT,
  type SplitLine,
} from '@visor/shared/orchestration';
import type { SettingsValues } from '@visor/shared/settings';
import { toolRegistration } from '@visor/shared/tool-catalog';
import { isChat, parseModelReference } from '@visor/shared/types';
import { findStage, type WorkflowConfig, workflowLookup } from '@visor/shared/workflow-config';

import { textOutput } from '@/server/tools/text-output';
import { ItemDoc, requireItem, type StoredItem } from '@/server/workflow/documents';
import { itemWorkflow } from '@/server/workflow/item-workflow';
import { refuseSubagent } from '@/server/workflow/primary-only';

import { carryOnRun } from './carry-on';
import { SplitDoc } from './documents';
import { checkLines, lineIds, parseLines } from './lines';
import { type MoveDependencies, moveRun } from './move';
import type { Peers } from './remote-runs';
import { messageRun, stopRun } from './runs';
import { checkStops } from './split';

type OrchestrationToolDependencies = MoveDependencies;

const MODEL_FORMAT =
  'Name a model as provider/model or provider/model:level, like anthropic/claude-opus-5-5:high.';

// Who may split: not a run or anything Visor started, which would split without the owner, and not
// a sandboxed conversation, which can't prepare the worktrees runs need. A chat starts runs
// whenever the owner asks; staged work, with Orchestrator on, proposes in the stage that waits for
// Start, or adds runs in the one that started them.
const proposalRefusal = (
  item: StoredItem,
  workflow: WorkflowConfig,
  settings: Pick<SettingsValues, 'orchestrator'>,
) => {
  if (item.runOf || item.origin === 'agent')
    return "A run, or a chat Visor started, can't split its work. Say in your answer how it could come apart.";

  if (item.sandboxed)
    return "A sandboxed conversation can't split its work: each run needs a worktree of its own.";

  // Its runs would work in the project without the review's limits.
  if (item.readOnly) return "A memory review only reads, so it can't split its work.";

  if (isChat(item)) return undefined;

  if (!settings.orchestrator)
    return 'Only a chat starts runs while Orchestrator is off. Say in your answer how the work could come apart.';

  const kind = findStage(workflow, item.stage)?.kind;

  return kind === 'split' || kind === 'runs'
    ? undefined
    : 'Staged work splits at its first stage, by reporting it with `split: true` when its instructions offer that.';
};

type LineArgs = {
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

  if (!found)
    throw new Error(
      `${name} isn't another linked instance. Leave \`instance\` out to run the part here.`,
    );

  return found.url;
};

const linesOf = (peers: Peers, args: readonly LineArgs[], used: readonly string[]): SplitLine[] => {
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

// The conversation that proposes, once it may: a chat's lines stop after a stage their workflow runs.
const readyToPropose = async (
  dependencies: OrchestrationToolDependencies,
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
const createProposeSplitTool = (dependencies: OrchestrationToolDependencies) =>
  defineTool({
    ...toolRegistration('propose_split'),
    description:
      "Propose splitting this work into parts that run at the same time, each in a conversation of its own with its own worktree and branch, when the owner asks for a split or the work's instructions say to. Give each part a short title and a brief that stands on its own: the goal, this part, and where it fits beside the others. `project` is another of the owner's project folders, `chat` makes a part a plain chat instead of staged work, `workflow` is a workflow id, `model` is provider/model or provider/model:level, `instance` names another linked instance to run the part on, where it works in that instance's own checkout, and in a chat `stopsAfter` is the stage id of its workflow the run hands back after, which defaults to where its workflow's runs hand back. Nothing starts until the owner presses Start, and they may change the parts first, so stop after calling it.",
    parameters: obj({
      lines: arr(
        obj({
          title: str({ minLength: 1, maxLength: SPLIT_TITLE_LIMIT }),
          brief: str({ minLength: 1, maxLength: SPLIT_BRIEF_LIMIT }),
          project: opt(str({ minLength: 1, maxLength: 4096 })),
          chat: opt(bool()),
          workflow: opt(str({ minLength: 1, maxLength: 40 })),
          model: opt(str({ minLength: 3, maxLength: 300 })),
          instance: opt(str({ minLength: 1, maxLength: 300 })),
          stopsAfter: opt(str({ minLength: 1, maxLength: 40 })),
        }),
        { minItems: 1, maxItems: SPLIT_LINE_LIMIT },
      ),
    }),
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'propose_split', context);

      const { used = [] } = (await api.snapshot(SplitDoc, api.conversationId, context)) ?? {};
      const lines = linesOf(dependencies.peers, args.lines, used);
      const item = await readyToPropose(dependencies, api, lines, context);

      await checkLines(
        lines,
        {
          settings: await dependencies.readSettings(),
          projects: await dependencies.projectFolders(),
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

        // A chat's runs stop where their lines say, and the chat stays a chat.
        if (isChat(item)) split.mode = 'chat';
        else delete split.mode;
      }, context);

      return {
        output: [{ type: 'text' as const, text: proposedText(lines, isChat(item)) }],
        control: { terminate: true as const },
      };
    },
  });

// The key of the conversation calling, which keeps the runs.
const callerKey = async (api: ToolExecutionApi, context: Context) => {
  const item = (await api.snapshot(ItemDoc, api.conversationId, context))?.item;

  if (!item) throw new Error('Only a conversation Visor tracks has runs.');

  return item.key;
};

const run = str({ minLength: 1, maxLength: 200, description: "The run's key or title." });

/** Passes the owner's answer or a steer to one of this conversation's runs. */
const createMessageRunTool = (dependencies: OrchestrationToolDependencies) =>
  defineTool({
    ...toolRegistration('message_run'),
    description:
      "Send a message to one of the runs this conversation started: the owner's answer to its question, a steer, or more work on its part. A run that handed back goes back to work and hands back again. The run sees none of this conversation, so say everything it needs.",
    parameters: obj({ run, message: str({ minLength: 1, maxLength: SPLIT_BRIEF_LIMIT }) }),
    // A rerun after a crash would send the message twice; the model sees the call was cut off.
    replay: 'unsafe',
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'message_run', context);

      const sent = await messageRun(
        dependencies,
        await callerKey(api, context),
        args.run,
        args.message,
      );

      return {
        output: [
          {
            type: 'text' as const,
            text: `Sent to "${sent.title}". It reports here when it settles or needs the owner.`,
          },
        ],
      };
    },
  });

/** Stops one of this conversation's runs. */
const createStopRunTool = (dependencies: OrchestrationToolDependencies) =>
  defineTool({
    ...toolRegistration('stop_run'),
    description:
      'Stop one of the runs this conversation started, when the owner says so. It keeps what it did, and counts as settled for this stage.',
    parameters: obj({ run }),
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'stop_run', context);

      const { run: stopped, unanswered } = await stopRun(
        dependencies,
        await callerKey(api, context),
        args.run,
      );

      return textOutput([`Stopped "${stopped.title}".`, unanswered].filter(Boolean).join(' '));
    },
  });

/** Takes one of a chat's runs that handed back further, on the owner's word. */
const createCarryOnRunTool = (dependencies: OrchestrationToolDependencies) =>
  defineTool({
    ...toolRegistration('carry_on_run'),
    description:
      "Take one of this chat's runs that handed back further, when the owner asks: it goes on from the stage after the one it stopped at, in the same conversation and worktree, and hands back again after `stage`, a later stage id of its workflow. Going past the stage that opens a pull request lets it open its own.",
    parameters: obj({ run, stage: str({ minLength: 1, maxLength: 40 }) }),
    // A rerun after a crash would send the run on twice; the model sees the call was cut off.
    replay: 'unsafe',
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'carry_on_run', context);

      const item = (await api.snapshot(ItemDoc, api.conversationId, context))?.item;

      // Going further can open a pull request, so only the owner's word sends a run on.
      if (!item?.ownerReplied)
        throw new Error(
          "Only the owner carries a run on, and they haven't written since its runs started. Ask them how far it should go.",
        );

      const carried = await carryOnRun(dependencies, item.key, args.run, args.stage);

      return textOutput(
        `"${carried.title}" carries on through ${args.stage}, and reports here as it goes.`,
      );
    },
  });

/**
 * Moves a run to another instance, or back here, on the owner's word: the run commits and says
 * where it got to, and a new run there carries the part on from its branch.
 */
const createMoveRunTool = (dependencies: OrchestrationToolDependencies) =>
  defineTool({
    ...toolRegistration('move_run'),
    description:
      "Move one of this conversation's runs to another linked instance, or back to this one, when the owner asks. The run commits its work and says where it got to; a new run on that instance carries the part on from its branch. `note` adds to the new run's brief.",
    parameters: obj({
      run,
      instance: str({
        minLength: 1,
        maxLength: 300,
        description: 'The instance by name or address.',
      }),
      note: opt(str({ minLength: 1, maxLength: 2000 })),
    }),
    // A rerun after a crash would ask the run to wrap up twice; the model sees the call was cut off.
    replay: 'unsafe',
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'move_run', context);

      const item = (await api.snapshot(ItemDoc, api.conversationId, context))?.item;

      if (!item?.ownerReplied)
        throw new Error(
          "Only the owner moves a run, and they haven't written since the split started. Ask them where it should go.",
        );

      await moveRun(dependencies, item.key, args.run, args.instance, args.note);

      return textOutput(
        `Asked it to commit and say where it got to. Once it has, a new run on ${args.instance} carries the part on, and reports here.`,
      );
    },
  });

/** The tools that split work or start runs from a chat, and keep track of the runs. */
export const createOrchestrationTools = (dependencies: OrchestrationToolDependencies) => [
  createProposeSplitTool(dependencies),
  createMoveRunTool(dependencies),
  createMessageRunTool(dependencies),
  createCarryOnRunTool(dependencies),
  createStopRunTool(dependencies),
];
