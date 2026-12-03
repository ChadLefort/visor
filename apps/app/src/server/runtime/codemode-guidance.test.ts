import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { defineExtension, section } from '@earendil-works/pi-durable';
import type { PromptInput } from '@earendil-works/pi-durable';

import { codemodeGuidanceExtension, codemodeListing } from './codemode-guidance';

const BASH = {
  name: 'bash',
  description: 'Run a shell command.',
  parameters: { type: 'object', properties: { command: { type: 'string' } } },
};

const inputWith = (tools: string[], callable = [BASH]) =>
  ({ agent: { tools: tools.map((name) => ({ name })), callable } }) as unknown as PromptInput;

const render = (tools: string[]) => {
  const [section] = codemodeGuidanceExtension.sections ?? [];

  return section?.render(inputWith(tools), BACKGROUND_CONTEXT);
};

it('nudges toward one script only while code mode is on', async () => {
  const guidance = await render(['read', 'codemode']);

  expect(guidance).toContain('including bash');
  expect(guidance).toContain('poll');
  expect(guidance).toContain('One independent command is a direct call');
  expect(await render(['read'])).toBeUndefined();
});

it('lists the tools scripts can call only where the conversation is offered codemode', async () => {
  const listing = codemodeListing(
    defineExtension({
      name: 'codemode',
      sections: [section('codemode', () => 'Tools scripts can call.')],
    }),
  ).sections?.[0];

  expect(await listing?.render(inputWith(['read', 'codemode'], []), BACKGROUND_CONTEXT)).toBe(
    'Tools scripts can call.',
  );
  expect(await listing?.render(inputWith(['read']), BACKGROUND_CONTEXT)).toBeUndefined();
});

it("always lists bash, which Pi Durable's cheapest-first listing leaves out", async () => {
  const listing = (text: string) =>
    codemodeListing(
      defineExtension({ name: 'codemode', sections: [section('codemode', () => text)] }),
    ).sections?.[0]?.render(inputWith(['codemode']), BACKGROUND_CONTEXT);

  const added = await listing('Tools scripts can call:\n\n### `read`\nRead a file.');

  expect(added).toStartWith('Tools scripts can call:\n\n### `read`\nRead a file.\n\n### `bash`\n');
  expect(added).toContain('Run a shell command.');
  expect(added).toContain('bash(args: {');

  const listed = 'Tools scripts can call:\n\n### `bash`\nRun a shell command.';

  expect(await listing(listed)).toBe(listed);
});
