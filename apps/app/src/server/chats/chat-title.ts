import { instanceToken, modelToken } from '@visor/shared/composer/mentions';
import type { MentionInstance } from '@visor/shared/composer/mentions';
import type { ModelChoice } from '@visor/shared/models/model-options';

import { firstLine } from './text';

type Named = { instances?: readonly MentionInstance[]; models?: readonly ModelChoice[] };

/** What a message asks for, without the machine and model it's sent to first. */
const asked = (content: string, { instances = [], models = [] }: Named) => {
  const tokens = new Set(
    [
      ...instances.map(instanceToken),
      ...models.flatMap(({ provider, modelId, thinkingLevel }) => [
        modelToken({ provider, id: modelId }),
        modelToken({ provider, id: modelId }, thinkingLevel),
      ]),
    ].map((token) => token.toLowerCase()),
  );

  let text = content.trimStart();

  for (;;) {
    const word = /^\S+/.exec(text)?.[0] ?? '';
    const rest = text.slice(word.length).trimStart();

    if (!rest || !tokens.has(word.toLowerCase().replace(/[,:]$/, ''))) return text;

    text = rest;
  }
};

export const chatTitle = (content: string, named: Named = {}) =>
  firstLine(asked(content, named), 80, 'Chat');
