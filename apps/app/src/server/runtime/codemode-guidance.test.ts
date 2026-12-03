import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { defineExtension, section } from '@earendil-works/pi-durable';
import type { PromptInput } from '@earendil-works/pi-durable';

import { codemodeGuidanceExtension, withCodemodeOnly } from './codemode-guidance';

const inputWith = (tools: string[]) =>
  ({ agent: { tools: tools.map((name) => ({ name })) } }) as unknown as PromptInput;

const render = (tools: string[]) => {
  const [section] = codemodeGuidanceExtension.sections ?? [];

  return section?.render(inputWith(tools), BACKGROUND_CONTEXT);
};

it('nudges toward one script only while code mode is on', async () => {
  const guidance = await render(['read', 'codemode']);

  expect(guidance).toContain('including bash');
  expect(guidance).toContain('poll');
  expect(guidance).toContain('searching and then reading what the search found');
  expect(await render(['read'])).toBeUndefined();
});

it('lists the tools scripts can call only where the conversation is offered codemode', async () => {
  const listing = withCodemodeOnly(
    defineExtension({
      name: 'codemode',
      sections: [section('codemode', () => 'Tools scripts can call.')],
    }),
  ).sections?.[0];

  expect(await listing?.render(inputWith(['read', 'codemode']), BACKGROUND_CONTEXT)).toBe(
    'Tools scripts can call.',
  );
  expect(await listing?.render(inputWith(['read']), BACKGROUND_CONTEXT)).toBeUndefined();
});
