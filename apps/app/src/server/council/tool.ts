import { defineTool } from '@earendil-works/pi-durable';
import { obj, str } from '@earendil-works/pi-schema';
import { COUNCIL_TEXT_LIMIT, type CouncilOutcome } from '@visor/shared/council';
import { toolRegistration } from '@visor/shared/tool-catalog';

import { refuseSubagent } from '~/server/workflow/primary-only';

import { proposeCouncil } from './proposal';
import { conversationSources, type CouncilDependencies } from './sources';

const REFUSALS: Record<Exclude<CouncilOutcome, 'proposed'>, (name: string) => string> = {
  missing: (name) => `${name} isn't one of the owner's councils that can run.`,
  busy: () =>
    'Another council of this conversation is still working. End your turn and wait for its report.',
  empty: () => 'Say what the council should work on in `request`.',
};

/**
 * Puts one of the owner's councils on the card above the composer. Nothing starts: the owner
 * changes the lineup and presses Start, so the turn ends here, as a question to the owner does.
 */
export const createProposeCouncilTool = (dependencies: CouncilDependencies) =>
  defineTool({
    ...toolRegistration('propose_council'),
    description:
      "Propose running one of the owner's councils: several workers take the same request on their own, then reviewers weigh what they returned. Use it only when the owner asks in words for a council by name; a message naming one as @council:<name> already shows its card. `request` is what the council works on, in the owner's words. The owner starts it from the card, and may change the lineup first, so stop after calling it.",
    parameters: obj({
      council: str({ minLength: 1, maxLength: 80, description: "The council's name." }),
      request: str({ minLength: 1, maxLength: COUNCIL_TEXT_LIMIT }),
    }),
    execute: async (args, api, context) => {
      await refuseSubagent(api, api.conversationId, 'propose_council', context);

      const sources = await conversationSources(dependencies, api.conversationId);
      const runnable = sources.councils.filter((council) => council.lineup);

      // Offered to every conversation, it says plainly when this one has no council to run.
      if (!runnable.length)
        throw new Error('The owner has no councils this conversation can run. Say so.');

      const outcome = await proposeCouncil(
        dependencies,
        api.conversationId,
        args.council,
        args.request,
        sources,
      );

      if (outcome !== 'proposed')
        throw new Error(
          `${REFUSALS[outcome](args.council)} Its councils: ${runnable.map((council) => council.name).join(', ')}.`,
        );

      return {
        output: [
          {
            type: 'text' as const,
            text: `Proposed the ${args.council} council. Nothing starts until the owner presses Start, and they may change its lineup first. Stop here.`,
          },
        ],
        control: { terminate: true as const },
      };
    },
  });
