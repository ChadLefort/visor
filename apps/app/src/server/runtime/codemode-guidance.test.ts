import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PromptInput } from '@earendil-works/pi-durable';

import { codemodeGuidanceExtension } from './codemode-guidance';

const render = (tools: string[]) => {
  const [section] = codemodeGuidanceExtension.sections ?? [];
  const input = { agent: { tools: tools.map((name) => ({ name })) } } as unknown as PromptInput;

  return section?.render(input, BACKGROUND_CONTEXT);
};

it('nudges toward one script only while code mode is on', async () => {
  expect(await render(['read', 'codemode'])).toContain('batch independent tool calls');
  expect(await render(['read'])).toBeUndefined();
});
