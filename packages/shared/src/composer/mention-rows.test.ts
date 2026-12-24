import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { StageAgentProgressSchema } from '../agents/stage-agents';
import { ModelOptionSchema } from '../models/model-options';
import fixtures from './mention-chips.fixtures.json';
import { mentionShown } from './mention-rows';
import { findMentions, MentionAgentDefinitionsSchema } from './mentions';
import { sentMessage } from './sent-message';

const sources = {
  ...fixtures.sources,
  models: z.array(ModelOptionSchema).parse(fixtures.sources.models),
  agents: z
    .array(StageAgentProgressSchema)
    .parse(fixtures.sources.agents.map((agent) => ({ stage: 'implement', ...agent }))),
  definitions: MentionAgentDefinitionsSchema.parse(fixtures.sources.definitions),
};

test.each(fixtures.cases)('names what $text mentions', ({ text, shown }) => {
  const found = findMentions(text, sources).map(({ from, to, mention }) => ({
    text: text.slice(from, to),
    ...mentionShown(mention),
  }));

  expect<unknown>(found).toEqual(shown);
});

test.each(fixtures.sent)('shows a sent message without its files: %#', ({ text, shown, files }) => {
  expect(sentMessage(text)).toMatchObject({ text: shown, files });
});
