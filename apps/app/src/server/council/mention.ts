import { getLogger } from '@logtape/logtape';
import { COUNCIL_PREFIX, messageIntent } from '@visor/shared/composer/mentions';
import type { CouncilChoice } from '@visor/shared/composer/mentions';
import type { SendNote } from '@visor/shared/composer/send-notes';

import type { DefinitionScope } from '~/server/workflow/definition-catalog';

import type { CouncilEntry } from './catalog';
import { proposeCouncil } from './proposal';
import { conversationSources, projectSources } from './sources';
import type { CouncilDependencies } from './sources';

const logger = getLogger(['visor', 'council']);

type CouncilNote = Pick<SendNote, 'council'>;

const MENTION = `@${COUNCIL_PREFIX}`;

const choiceOf = ({ name, description, problem }: CouncilEntry): CouncilChoice => ({
  name,
  ...(description ? { description } : {}),
  ...(problem ? { problem } : {}),
});

const namedCouncil = (text: string, councils: readonly CouncilEntry[]) =>
  messageIntent(text, { instances: [], models: [], councils: councils.map(choiceOf) }).council;

export const applyCouncilMention = async (
  dependencies: CouncilDependencies,
  key: string,
  text: string,
): Promise<CouncilNote> => {
  if (!text.includes(MENTION)) return {};

  const conversation = await dependencies.engine().conversationFor(key);
  const sources = await conversationSources(dependencies, conversation.id);
  const named = namedCouncil(text, sources.councils);

  if (!named) return {};

  const outcome = await proposeCouncil(
    dependencies,
    conversation.id,
    named.name,
    named.request,
    sources,
  );

  return { council: { name: named.name, outcome } };
};

export const newChatCouncil = async (
  dependencies: CouncilDependencies,
  text: string,
  scope: DefinitionScope,
) => {
  if (!text.includes(MENTION)) return undefined;

  const { councils } = await projectSources(dependencies, scope);
  const named = namedCouncil(text, councils);

  if (!named) return undefined;

  const entry = councils.find((council) => council.name === named.name);
  const outcome = !entry?.lineup ? 'missing' : named.request ? 'proposed' : 'empty';

  return {
    note: { council: { name: named.name, outcome } } satisfies CouncilNote,
    propose: async (key: string) => {
      if (outcome !== 'proposed') return;

      const conversation = await dependencies.engine().conversationFor(key);
      const sources = await conversationSources(dependencies, conversation.id);

      const proposed = await proposeCouncil(
        dependencies,
        conversation.id,
        named.name,
        named.request,
        {
          ...sources,
          councils,
        },
      );

      // Read from the same councils, only a council already working could refuse it, which a
      // chat that just started has none of.
      if (proposed !== 'proposed') {
        logger.warning("A new chat's council card was not shown: {proposed}", { proposed });
      }
    },
  };
};
