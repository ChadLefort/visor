import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { agentTone } from './agent-tones';
import cases from './agent-tones.fixtures.json';
import { AGENT_COLORS } from './stage-agents';

const ToneCasesSchema = z.array(
  z.object({ name: z.string(), color: z.optional(z.enum(AGENT_COLORS)), tone: z.string() }),
);

test.each(z.parse(ToneCasesSchema, cases))('$name', ({ color, tone }) => {
  expect<string>(agentTone(color)).toBe(tone);
});
