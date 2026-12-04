import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { defineExtension, section } from '@earendil-works/pi-durable';
import type { Extension, PromptInput } from '@earendil-works/pi-durable';
import { createCodemodeExtension } from '@earendil-works/pi-durable/codemode';

import { codemodeGuidanceExtension, codemodeListing } from './codemode-guidance';

const schemaTool = (name: string, description: string, extra: Record<string, unknown> = {}) => ({
  name,
  description,
  parameters: { type: 'object', properties: { input: { type: 'string' } } },
  ...extra,
});

const BASH = schemaTool('bash', 'Run a shell command.', {
  structuredOutputSchema: {
    type: 'object',
    properties: { output: { type: 'string' }, exitCode: { type: 'number' } },
  },
});

const READ = schemaTool('read', 'Read a file.', {
  structuredOutputSchema: { type: 'string' },
});

const EDIT = schemaTool('edit', 'Edit a file.');
const MCP = schemaTool('mcp__docs__search', 'Search docs.');

const inputWith = (
  tools: string[],
  callable = [BASH, READ, EDIT, MCP],
  extensions: Extension[] = [],
) =>
  ({
    agent: { tools: tools.map((name) => ({ name })), callable, extensions },
  }) as unknown as PromptInput;

const render = (tools: string[]) => {
  const [section] = codemodeGuidanceExtension.sections ?? [];

  return section?.render(inputWith(tools), BACKGROUND_CONTEXT);
};

it('nudges toward one codemode script only while code mode is on', async () => {
  const guidance = await render(['read', 'codemode']);

  expect(guidance).toContain('Codemode scripts can call every tool you have');
  expect(guidance).toContain('including bash');
  expect(guidance).toContain('poll');
  expect(guidance).toContain('One independent command is a direct call');
  expect(guidance).toContain('--json bucket');
  expect(guidance).toContain("bucket === 'fail'");
  expect(guidance).toContain("startsWith('[')");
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

it('lists only un-offered script tools plus bash and read, placing bash before MCP namespaces', async () => {
  const docsExtension = defineExtension({
    name: 'durable.mcp.docs',
    namespace: { name: 'docs', description: 'Project documentation.' },
    tools: [MCP as never],
  });

  const listing = codemodeListing(
    createCodemodeExtension({
      sandbox: {} as never,
      models: false,
    }),
  ).sections?.[0];

  const text = await listing?.render(
    inputWith(['codemode', 'bash', 'read', 'edit'], [EDIT, MCP, READ, BASH], [docsExtension]),
    BACKGROUND_CONTEXT,
  );

  expect(text).toBeDefined();
  expect(text).not.toContain('### `edit`');
  expect(text).toContain('### `bash`');
  expect(text).toContain('### `read`');
  expect(text).toContain('## docs\nProject documentation.');
  expect(text).toContain('mcp__docs__search');
  expect(text!.indexOf('### `bash`')).toBeLessThan(text!.indexOf('## docs'));
});
