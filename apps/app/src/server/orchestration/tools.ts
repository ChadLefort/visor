import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { arr, bool, int, obj, opt, str } from '@earendil-works/pi-schema';
import type { Static } from '@earendil-works/pi-schema';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';
import {
  SPLIT_BRIEF_LIMIT,
  SPLIT_LINE_LIMIT,
  SPLIT_TITLE_LIMIT,
} from '@visor/shared/workflow/orchestration';

import { stableKey } from '~/server/chats/chat-key';
import { refuseExtraFields, requireField } from '~/server/tools/action-fields';
import { textOutput } from '~/server/tools/text-output';
import { ItemDoc } from '~/server/workflow/documents';
import { wordsFor } from '~/server/workflow/owners-word';
import { refuseSubagent } from '~/server/workflow/primary-only';

import { carryOnRun } from './carry-on';
import { startExec } from './exec';
import type { ExecDependencies } from './exec';
import { EXEC_COMMAND_LIMIT, EXEC_MINUTES_LIMIT } from './linked-runs';
import { moveRun } from './move';
import type { MoveDependencies } from './move';
import { proposeSplit } from './propose';
import { messageRun, stopRun } from './runs';

const DEFAULT_MINUTES = 30;

const PART = {
  title: str({ minLength: 1, maxLength: SPLIT_TITLE_LIMIT }),
  brief: str({ minLength: 1, maxLength: SPLIT_BRIEF_LIMIT }),
  project: opt(str({ minLength: 1, maxLength: 4096 })),
  chat: opt(bool()),
  workflow: opt(str({ minLength: 1, maxLength: 40 })),
  model: opt(str({ minLength: 3, maxLength: 300 })),
  stopsAfter: opt(str({ minLength: 1, maxLength: 40 })),
};

const LINKED_PART = { ...PART, instance: opt(str({ minLength: 1, maxLength: 300 })) };

const partsOf = <Part extends typeof PART>(part: Part) =>
  opt(arr(obj(part), { minItems: 1, maxItems: SPLIT_LINE_LIMIT }));

const PARAMETERS = {
  action: StringEnum(['start', 'message', 'stop', 'continue'] as const),
  parts: partsOf(PART),
  run: opt(str({ minLength: 1, maxLength: 200, description: "The run's key or title." })),
  message: opt(str({ minLength: 1, maxLength: SPLIT_BRIEF_LIMIT })),
  stage: opt(str({ minLength: 1, maxLength: 40 })),
};

const LINKED_PARAMETERS = obj({
  ...PARAMETERS,
  action: StringEnum(['start', 'message', 'stop', 'continue', 'move', 'exec'] as const),
  parts: partsOf(LINKED_PART),
  instance: opt(
    str({ minLength: 1, maxLength: 300, description: 'A linked instance or VM by name.' }),
  ),
  note: opt(str({ minLength: 1, maxLength: 2000 })),
  command: opt(str({ minLength: 1, maxLength: EXEC_COMMAND_LIMIT })),
  minutes: opt(int({ minimum: 1, maximum: EXEC_MINUTES_LIMIT })),
});

type Args = Static<typeof LINKED_PARAMETERS>;

type Action = Args['action'];

const FIELDS: Record<Action, ReadonlySet<string>> = {
  start: new Set(['parts']),
  message: new Set(['run', 'message']),
  stop: new Set(['run']),
  continue: new Set(['run', 'stage']),
  move: new Set(['run', 'instance', 'note']),
  exec: new Set(['instance', 'command', 'minutes']),
};

const trackedItem = async (api: ToolExecutionApi, context: Context) => {
  const item = (await api.snapshot(ItemDoc, api.conversationId, context))?.item;

  if (!item) throw new Error('Only a conversation Visor tracks has runs.');

  return item;
};

const ownerSaidSo = async (api: ToolExecutionApi, context: Context, refusal: string) => {
  const item = await trackedItem(api, context);

  if (!(await wordsFor(api, context)).owner) throw new Error(refusal);

  return item;
};

type RunToolDependencies = { runs: MoveDependencies; exec: ExecDependencies };

type Act = (
  dependencies: RunToolDependencies,
  args: Args,
  api: ToolExecutionApi,
  context: Context,
) => Promise<string>;

const ACTIONS: Record<Exclude<Action, 'start'>, Act> = {
  message: async ({ runs }, args, api, context) => {
    const sent = await messageRun(
      runs,
      (await trackedItem(api, context)).key,
      requireField(args.run, 'message', 'run'),
      requireField(args.message, 'message', 'message'),
      {
        requestId: stableKey('said', [String(api.conversationId), String(api.taskId), api.callId]),
        word: (await wordsFor(api, context)).owner,
      },
    );

    return `Sent to "${sent.title}". It reports here when it settles or needs the owner.`;
  },
  stop: async ({ runs }, args, api, context) => {
    const { run: stopped, unanswered } = await stopRun(
      runs,
      (await trackedItem(api, context)).key,
      requireField(args.run, 'stop', 'run'),
    );

    return [`Stopped "${stopped.title}".`, unanswered].filter(Boolean).join(' ');
  },
  continue: async ({ runs }, args, api, context) => {
    const stage = requireField(args.stage, 'continue', 'stage');

    const item = await ownerSaidSo(
      api,
      context,
      "Only the owner carries a run on, and they haven't written since its runs started. Ask them how far it should go.",
    );

    const carried = await carryOnRun(
      runs,
      item.key,
      requireField(args.run, 'continue', 'run'),
      stage,
    );

    return `"${carried.title}" carries on through ${stage}, and reports here as it goes.`;
  },
  move: async ({ runs }, args, api, context) => {
    const instance = args.instance ?? runs.self().url;

    const item = await ownerSaidSo(
      api,
      context,
      "Only the owner moves a run, and they haven't written since the split started. Ask them where it should go.",
    );

    await moveRun(runs, item.key, requireField(args.run, 'move', 'run'), instance, args.note);

    return `Asked it to commit and say where it got to. Once it has, a new run ${args.instance ? `on ${args.instance}` : 'here'} carries the part on, and reports here.`;
  },
  exec: ({ exec }, args, api, context) =>
    startExec(
      exec,
      api,
      {
        instance: requireField(args.instance, 'exec', 'instance'),
        command: requireField(args.command, 'exec', 'command'),
        minutes: args.minutes ?? DEFAULT_MINUTES,
      },
      context,
    ),
};

const DESCRIPTION = [
  'Start and steer runs: conversations of their own, each with its own worktree and branch, that work on parts of this work at the same time and report back here. Pick what to do with `action`.',
  "`start` proposes `parts` when the owner asks for runs or the work's instructions say to split. Give each a short title and a brief that stands on its own: the goal, this part, and where it fits beside the others. `project` is another of the owner's project directories, `chat` makes a part a plain chat instead of staged work, `workflow` is a workflow id, `model` is provider/model or provider/model:level, and in a chat `stopsAfter` is the stage id of its workflow the run hands back after. Nothing starts until the owner presses Start, and they may change the parts first, so stop after calling it. One piece of work, like a single todo, isn't a split: do it here, or start a `chat` for it with `hand_off`.",
  "`message` sends `message` to `run`: the owner's answer to its question, a steer, or more work. A run that handed back goes back to work. The run sees none of this conversation, so say everything it needs.",
  '`stop` stops `run` when the owner says so. It keeps what it did.',
  "`continue` takes `run`, one of this chat's runs that handed back, on through the later `stage` of its workflow, when the owner asks. Going past the stage that opens a pull request lets it open its own.",
].join(' ');

const LINKED = [
  "The owner has linked instances or VMs, which can take work too. In `start`, a part's `instance` names the one to run it on, in its own checkout.",
  '`move` moves `run` to `instance`, or back here without one, when the owner asks. It commits and says where it got to, and a new run there carries the part on from its branch, with `note` added to its brief.',
  `\`exec\` runs a shell \`command\` on \`instance\` against this conversation's work as it stands, uncommitted changes included, in a worktree of that instance's own checkout, such as a long test suite on a faster machine. It needs a conversation with a repository; without one, start a chat there with \`hand_off\`. It stops after \`minutes\` (${DEFAULT_MINUTES} unless you say, at most ${EXEC_MINUTES_LIMIT}). It makes no run and needs no word from the owner. The call returns at once, and the exit code and the end of the output come back here as a report when it finishes, so go on with other work or end your turn.`,
].join(' ');

const act =
  (dependencies: RunToolDependencies) =>
  async (args: Args, api: ToolExecutionApi, context: Context) => {
    await refuseSubagent(api, api.conversationId, 'run', context);

    refuseExtraFields(args.action, args, FIELDS);

    if (args.action !== 'start') {
      return textOutput(await ACTIONS[args.action](dependencies, args, api, context));
    }

    const parts = requireField(args.parts, 'start', 'parts');

    return {
      ...textOutput(await proposeSplit(dependencies.runs, api, parts, context)),
      control: { terminate: true as const },
    };
  };

export const createRunTools = (dependencies: RunToolDependencies) => {
  const shared = {
    ...toolRegistration('run'),
    callers: ['model' as const],
    replay: 'unsafe' as const,
  };

  const execute = act(dependencies);

  return {
    local: defineTool({
      ...shared,
      description: DESCRIPTION,
      parameters: obj(PARAMETERS),
      execute,
    }),
    linked: defineTool({
      ...shared,
      description: `${DESCRIPTION} ${LINKED}`,
      parameters: LINKED_PARAMETERS,
      execute,
    }),
  };
};
