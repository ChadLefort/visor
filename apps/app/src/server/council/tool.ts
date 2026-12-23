import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import type { ConversationId, ToolExecutionApi } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import type { Static } from '@earendil-works/pi-schema';
import { COUNCIL_TEXT_LIMIT, memberLabel, memberTitle } from '@visor/shared/agents/council';
import type {
  ApplyCouncil,
  Council,
  CouncilMember,
  CouncilOutcome,
  CouncilPhase,
  CouncilRun,
  EditCouncil,
} from '@visor/shared/agents/council';
import { objectKeys } from '@visor/shared/object-keys';
import { TOOL_CATALOG, toolRegistration } from '@visor/shared/tools/tool-catalog';

import { refuseExtraFields, requireField } from '~/server/tools/action-fields';
import { textOutput } from '~/server/tools/text-output';
import { ItemDoc } from '~/server/workflow/documents';
import { refuseSubagent } from '~/server/workflow/primary-only';

import { isWorking } from './coordinator';
import { CouncilDoc } from './documents';
import { proposeCouncil, stopCouncil, stopCouncilMember } from './proposal';
import { conversationSources } from './sources';
import type { ConversationSources, CouncilDependencies } from './sources';
import { readCouncil } from './view';

const REFUSALS: Record<Exclude<CouncilOutcome, 'proposed'>, (name: string) => string> = {
  missing: (name) => `${name} isn't one of the owner's councils that can run.`,
  busy: () =>
    'Another council of this conversation is still working. End your turn and wait for its report.',
  empty: () => 'Say what the council should work on in `request`.',
};

const council = str({ minLength: 1, maxLength: 80, description: "The council's name." });
const request = str({ minLength: 1, maxLength: COUNCIL_TEXT_LIMIT });

const NO_COUNCILS = 'The owner has no councils this conversation can run.';

const councilNames = ({ councils }: ConversationSources) => {
  const lines = councils
    .filter((each) => each.lineup)
    .map(({ name, description, lineup }) =>
      [
        `- ${name}`,
        lineup?.mode === 'changes' && ' (makes changes, in a worktree you prepare first)',
        description && `: ${description}`,
      ]
        .filter(Boolean)
        .join(''),
    );

  return lines.length ? `The owner's councils:\n${lines.join('\n')}` : undefined;
};

const propose = async (
  dependencies: CouncilDependencies,
  id: ConversationId,
  name: string,
  text: string,
) => {
  const sources = await conversationSources(dependencies, id);
  const names = councilNames(sources);

  if (!names) throw new Error(`${NO_COUNCILS} Say so.`);

  const outcome = await proposeCouncil(dependencies, id, name, text, sources);

  if (outcome !== 'proposed') throw new Error(`${REFUSALS[outcome](name)} ${names}`);
};

const trackedItem = async (api: ToolExecutionApi, context: Context) => {
  const item = (await api.snapshot(ItemDoc, api.conversationId, context))?.item;

  if (!item) throw new Error('Only a conversation Visor tracks runs councils.');

  return item;
};

const PHASES: Record<CouncilPhase, string> = {
  workers: 'is working: its workers are on it',
  reviewers: 'is working: its reviewers are on it',
  decide: 'finished, and waits for the owner to pick what to apply',
  apply: 'is applying its changes',
  done: 'finished',
  failed: 'failed',
  stopped: 'was stopped',
};

const ERROR_LIMIT = 500;

const memberLine = (member: CouncilMember) =>
  `- ${memberTitle(member)} (${memberLabel(member)}): ${member.state}${member.error ? `, ${member.error.slice(0, ERROR_LIMIT)}` : ''}`;

const runText = ({ council, phase, error, decision, members }: CouncilRun) => {
  const shown = decision?.state === 'running' && phase === 'decide' ? 'apply' : phase;

  return [
    `The ${council} council ${PHASES[shown]}${error ? `: ${error}` : '.'}`,
    ...(decision?.error ? [`The last pick didn't land: ${decision.error}`] : []),
    ...members.map(memberLine),
  ].join('\n');
};

const statusText = ({ proposal, runs }: Council) => {
  const latest = runs.at(-1);

  return (
    [
      proposal &&
        `The ${proposal.council} council's card waits for the owner to start or dismiss it.`,
      latest && runText(latest),
    ]
      .filter(Boolean)
      .join('\n\n') || 'This conversation has no council yet.'
  );
};

type Start = (key: string, input: EditCouncil) => Promise<Council>;

type Apply = (key: string, run: string, pick: ApplyCouncil) => Promise<Council>;

const PARAMETERS = obj({
  action: StringEnum(objectKeys(TOOL_CATALOG.council.actions)),
  council: opt(council),
  request: opt(request),
  member: opt(
    str({ minLength: 1, maxLength: 40, description: 'The member to stop, like "Worker 2".' }),
  ),
  pick: opt(
    str({
      minLength: 1,
      maxLength: 40,
      description: 'What to apply: `plan`, one worker like "Worker 2", or `none`.',
    }),
  ),
});

type Args = Static<typeof PARAMETERS>;

const FIELDS: Record<Args['action'], ReadonlySet<string>> = {
  propose: new Set(['council', 'request']),
  start: new Set(['council', 'request']),
  status: new Set(['council']),
  stop: new Set(['council', 'member']),
  apply: new Set(['council', 'pick']),
};

type Named = { council: string; request: string };

const named = async (
  dependencies: CouncilDependencies,
  id: ConversationId,
  args: Args,
): Promise<Named> => {
  if (!args.council) {
    const names = councilNames(await conversationSources(dependencies, id)) ?? NO_COUNCILS;

    throw new Error(`${args.action} needs \`council\`. ${names}`);
  }

  return { council: args.council, request: requireField(args.request, args.action, 'request') };
};

const ended = (text: string) => ({ ...textOutput(text), control: { terminate: true as const } });

/**
 * Puts one of the owner's councils on the card above the composer. Nothing starts: the owner
 * changes the lineup and presses Start, so the turn ends here, as a question to the owner does.
 */
const proposeAction = async (
  dependencies: CouncilDependencies,
  api: ToolExecutionApi,
  args: Named,
) => {
  await propose(dependencies, api.conversationId, args.council, args.request);

  return ended(
    `Proposed the ${args.council} council. Nothing starts until the owner presses Start, and they may change its lineup first. Stop here.`,
  );
};

const startAction = async (
  dependencies: CouncilDependencies,
  start: Start,
  api: ToolExecutionApi,
  args: Named,
  context: Context,
) => {
  const id = api.conversationId;
  const item = await trackedItem(api, context);

  if (!item.ownerReplied && !item.cronAsked) {
    throw new Error(
      "Only the owner starts a council, and they haven't written since this work or its last council started. Propose it instead, so they start it from its card.",
    );
  }

  const found = (await conversationSources(dependencies, id)).councils.find(
    (each) => each.name.toLowerCase() === args.council.toLowerCase(),
  );

  if (found?.scope === 'project') {
    throw new Error(
      `The ${found.name} council comes from this project's own files, so only the owner starts it. Propose it instead, so they start it from its card.`,
    );
  }

  const card = (await api.snapshot(CouncilDoc, id, context))?.proposal;
  const shown = card?.council.toLowerCase() === args.council.toLowerCase();

  if (card?.stage && !shown) {
    throw new Error(
      `The ${card.council} council's card holds this stage. Ask the owner to start or dismiss it first.`,
    );
  }

  if (!shown) await propose(dependencies, id, args.council, args.request);

  const proposal = (await api.snapshot(CouncilDoc, id, context))?.proposal;

  if (!proposal) throw new Error('The council card went away before it started. Say so.');

  await start(item.key, { id: proposal.id, request: proposal.request, lineup: proposal.lineup });

  return ended(
    `Started the ${proposal.council} council. Its report arrives as a message, so stop here.`,
  );
};

const stopAction = async (
  dependencies: CouncilDependencies,
  api: ToolExecutionApi,
  member: string | undefined,
  context: Context,
) => {
  const { key } = await trackedItem(api, context);
  const { runs } = await readCouncil(dependencies, api.conversationId);
  const run = runs.findLast(isWorking);

  if (!run) throw new Error('No council of this conversation is working.');

  if (member) {
    await stopCouncilMember(dependencies, key, run.id, member);

    return textOutput(`Stopped ${member} of the ${run.council} council. The rest go on.`);
  }

  await stopCouncil(dependencies, key, run.id);

  return textOutput(`Stopped the ${run.council} council.`);
};

const WORKER_PICK = /^(?:worker\s*)?(\d+)$/iu;

const pickOf = (text: string): ApplyCouncil => {
  const choice = text.trim().toLowerCase();

  if (choice === 'plan' || choice === 'none') return { choice };

  const worker = WORKER_PICK.exec(choice)?.[1];

  if (!worker) {
    throw new Error(`Pick \`plan\`, one worker like "Worker 2", or \`none\`, not ${text}.`);
  }

  return { choice: 'worker', worker: Number(worker) };
};

const APPLYING: Record<ApplyCouncil['choice'], string> = {
  plan: "Applying the reviewers' plan.",
  worker: "Applying that worker's changes.",
  none: 'Dropping every change.',
};

const applyAction = async (
  dependencies: CouncilDependencies,
  apply: Apply,
  api: ToolExecutionApi,
  picked: string,
  context: Context,
) => {
  const { key, ownerReplied } = await trackedItem(api, context);
  const { runs } = await readCouncil(dependencies, api.conversationId);
  const run = runs.findLast(({ phase }) => phase === 'decide');

  if (!run) throw new Error('No council of this conversation waits for a pick.');

  if (!ownerReplied) {
    throw new Error(
      "Only the owner picks what lands, and they haven't written since the council finished or its last pick. End your turn and wait for their pick.",
    );
  }

  const pick = pickOf(picked);

  await apply(key, run.id, pick);

  return ended(
    `${APPLYING[pick.choice]} A message says what landed, or why it didn't, so stop here.`,
  );
};

const DESCRIPTION = [
  "Run the owner's councils: several workers take the same request on their own, then reviewers weigh what they returned. Pick what to do with `action`.",
  "`propose` puts the `council` named, with `request` in the owner's words, on a card above the composer, when the owner mentions a council by name but wants to look at it first. A message naming one as @council:<name> already shows its card. The owner starts it from the card, and may change the lineup first, so stop after calling it.",
  '`start` starts the `council` on `request` now, when the owner asks you in words to run or retry it; a card already up for that council starts as it is. A conversation runs one council at a time. Its report arrives as a message, so stop after calling it.',
  "`status` names the owner's councils, and says how this conversation's latest one is going: its phase, and each worker's and reviewer's model, state and error. Use it when the owner asks about a council or one of its members, or wants several models' opinions without naming a council.",
  '`stop` stops the working council when the owner says so, the same as the Stop council control on its card. Name one `member`, like "Worker 2", to stop only that one: the rest go on, and the reviewers hear it stopped.',
  "`apply` lands the owner's `pick` from a finished council that makes changes, the same as Apply under its report. Use it when they pick in words, and never copy a worker's changes over yourself. If they want a pick changed, apply it first and edit once a message says it landed, so stop after calling it.",
].join(' ');

export const createCouncilTool = (
  dependencies: CouncilDependencies,
  { start, apply }: { start: Start; apply: Apply },
) =>
  defineTool({
    ...toolRegistration('council'),
    description: DESCRIPTION,
    parameters: PARAMETERS,
    callers: ['model'],
    replay: 'unsafe',
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'council', context);

      refuseExtraFields(args.action, args, FIELDS);

      const id = api.conversationId;

      if (args.action === 'propose') {
        return proposeAction(dependencies, api, await named(dependencies, id, args));
      }

      if (args.action === 'start') {
        return startAction(dependencies, start, api, await named(dependencies, id, args), context);
      }

      if (args.action === 'stop') return stopAction(dependencies, api, args.member, context);

      if (args.action === 'apply') {
        const picked = requireField(args.pick, args.action, 'pick');

        return applyAction(dependencies, apply, api, picked, context);
      }

      const status = statusText(await readCouncil(dependencies, id));
      const names = councilNames(await conversationSources(dependencies, id)) ?? NO_COUNCILS;

      return textOutput(`${status}\n\n${names}`);
    },
  });
