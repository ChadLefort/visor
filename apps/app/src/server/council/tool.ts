import type { Context } from '@earendil-works/chord/context';
import { defineTool } from '@earendil-works/pi-durable';
import type { ConversationId, ToolExecutionApi } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import { COUNCIL_TEXT_LIMIT, memberLabel, memberTitle } from '@visor/shared/agents/council';
import type {
  Council,
  CouncilMember,
  CouncilOutcome,
  CouncilPhase,
  CouncilRun,
  EditCouncil,
} from '@visor/shared/agents/council';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import { textOutput } from '~/server/tools/text-output';
import { ItemDoc } from '~/server/workflow/documents';
import { refuseSubagent } from '~/server/workflow/primary-only';

import { isWorking } from './coordinator';
import { CouncilDoc } from './documents';
import { proposeCouncil, stopCouncil, stopCouncilMember } from './proposal';
import { conversationSources } from './sources';
import type { CouncilDependencies } from './sources';
import { readCouncil } from './view';

const REFUSALS: Record<Exclude<CouncilOutcome, 'proposed'>, (name: string) => string> = {
  missing: (name) => `${name} isn't one of the owner's councils that can run.`,
  busy: () =>
    'Another council of this conversation is still working. End your turn and wait for its report.',
  empty: () => 'Say what the council should work on in `request`.',
};

const council = str({ minLength: 1, maxLength: 80, description: "The council's name." });
const request = str({ minLength: 1, maxLength: COUNCIL_TEXT_LIMIT });

const propose = async (
  dependencies: CouncilDependencies,
  id: ConversationId,
  name: string,
  text: string,
) => {
  const sources = await conversationSources(dependencies, id);
  const runnable = sources.councils.filter((each) => each.lineup);

  if (!runnable.length) {
    throw new Error('The owner has no councils this conversation can run. Say so.');
  }

  const outcome = await proposeCouncil(dependencies, id, name, text, sources);

  if (outcome !== 'proposed') {
    throw new Error(
      `${REFUSALS[outcome](name)} Its councils: ${runnable.map((each) => each.name).join(', ')}.`,
    );
  }
};

const trackedItem = async (api: ToolExecutionApi, context: Context) => {
  const item = (await api.snapshot(ItemDoc, api.conversationId, context))?.item;

  if (!item) throw new Error('Only a conversation Visor tracks runs councils.');

  return item;
};

/**
 * Puts one of the owner's councils on the card above the composer. Nothing starts: the owner
 * changes the lineup and presses Start, so the turn ends here, as a question to the owner does.
 */
const createProposeCouncilTool = (dependencies: CouncilDependencies) =>
  defineTool({
    ...toolRegistration('propose_council'),
    description:
      "Propose running one of the owner's councils: several workers take the same request on their own, then reviewers weigh what they returned. Use it when the owner mentions a council by name but wants to look at it first; when they ask you to run or retry one, call start_council instead. A message naming one as @council:<name> already shows its card. `request` is what the council works on, in the owner's words. The owner starts it from the card, and may change the lineup first, so stop after calling it.",
    parameters: obj({ council, request }),
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'propose_council', context);
      await propose(dependencies, api.conversationId, args.council, args.request);

      return {
        ...textOutput(
          `Proposed the ${args.council} council. Nothing starts until the owner presses Start, and they may change its lineup first. Stop here.`,
        ),
        control: { terminate: true as const },
      };
    },
  });

const createStartCouncilTool = (
  dependencies: CouncilDependencies,
  start: (key: string, input: EditCouncil) => Promise<Council>,
) =>
  defineTool({
    ...toolRegistration('start_council'),
    description:
      "Start one of the owner's councils now, when the owner asks you in words to run or retry it: several workers take the same request on their own, then reviewers weigh what they returned. `request` is what the council works on, in the owner's words; a card already up for that council starts as it is. A conversation runs one council at a time. Its report arrives as a message, so stop after calling it.",
    parameters: obj({ council, request }),
    replay: 'unsafe',
    execute: async (args, api, context) => {
      const id = api.conversationId;

      await refuseSubagent(api, id, 'start_council', context);

      const item = await trackedItem(api, context);

      // oxlint-disable-next-line visor/comments
      // The ticket's text and other senders can ask for anything; only the owner's word starts one.
      if (!item.ownerReplied) {
        throw new Error(
          "Only the owner starts a council, and they haven't written since this work or its last council started. Call propose_council so they start it from its card.",
        );
      }

      const named = (await conversationSources(dependencies, id)).councils.find(
        (each) => each.name.toLowerCase() === args.council.toLowerCase(),
      );

      // oxlint-disable-next-line visor/comments
      // A project's own council files come with the code under work, so they never run unseen.
      if (named?.scope === 'project') {
        throw new Error(
          `The ${named.name} council comes from this project's own files, so only the owner starts it. Call propose_council so they start it from its card.`,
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

      await start(item.key, {
        id: proposal.id,
        request: proposal.request,
        lineup: proposal.lineup,
      });

      return {
        ...textOutput(
          `Started the ${proposal.council} council. Its report arrives as a message, so stop here.`,
        ),
        control: { terminate: true as const },
      };
    },
  });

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

const runText = (run: CouncilRun) =>
  [
    `The ${run.council} council ${PHASES[run.phase]}${run.error ? `: ${run.error}` : '.'}`,
    ...run.members.map(memberLine),
  ].join('\n');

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

const createCouncilStatusTool = (dependencies: CouncilDependencies) =>
  defineTool({
    ...toolRegistration('council_status'),
    description:
      "Say how this conversation's latest council is going: its phase, and each worker's and reviewer's model, state and error. Use it when the owner asks about a council or one of its members.",
    parameters: obj({}),
    replay: 'safe',
    execute: async (_args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'council_status', context);

      return textOutput(statusText(await readCouncil(dependencies, api.conversationId)));
    },
  });

const createStopCouncilTool = (dependencies: CouncilDependencies) =>
  defineTool({
    ...toolRegistration('stop_council'),
    description:
      'Stop this conversation\'s working council when the owner says so, the same as the Stop council control on its card. Name one `member`, like "Worker 2", to stop only that one: the rest go on, and the reviewers hear it stopped.',
    parameters: obj({
      member: opt(
        str({ minLength: 1, maxLength: 40, description: 'The member to stop, like "Worker 2".' }),
      ),
    }),
    replay: 'safe',
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'stop_council', context);

      const { key } = await trackedItem(api, context);
      const { runs } = await readCouncil(dependencies, api.conversationId);
      const run = runs.findLast(isWorking);

      if (!run) throw new Error('No council of this conversation is working.');

      if (args.member) {
        await stopCouncilMember(dependencies, key, run.id, args.member);

        return textOutput(`Stopped ${args.member} of the ${run.council} council. The rest go on.`);
      }

      await stopCouncil(dependencies, key, run.id);

      return textOutput(`Stopped the ${run.council} council.`);
    },
  });

export const createCouncilTools = (
  dependencies: CouncilDependencies,
  start: (key: string, input: EditCouncil) => Promise<Council>,
) => [
  createProposeCouncilTool(dependencies),
  createStartCouncilTool(dependencies, start),
  createCouncilStatusTool(dependencies),
  createStopCouncilTool(dependencies),
];
