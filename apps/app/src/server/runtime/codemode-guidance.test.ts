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

const render = (tools: string[], callable = [BASH, READ, EDIT, MCP]) => {
  const [section] = codemodeGuidanceExtension.sections ?? [];

  return section?.render(inputWith(tools, callable), BACKGROUND_CONTEXT);
};

const directOnlyNames = (guidance: string | undefined) => {
  const match = /, except ([^.]+), which (?:is a direct call|are direct calls) only\./.exec(
    guidance ?? '',
  );

  return match?.[1] ? match[1].split(/, | and /) : [];
};

it('nudges toward one codemode script and lists only the direct-only tools offered in this chat', async () => {
  const guidance = await render(['read', 'bash', 'ask', 'run', 'codemode', 'tool_search']);

  expect(guidance).toContain('Work in codemode scripts');
  expect(guidance).toContain('bash resolves to { output, truncated, exitCode }');
  expect(directOnlyNames(guidance)).toEqual(['ask', 'run', 'codemode', 'tool_search']);
  expect(guidance).not.toContain('claude_artifact');
  expect(guidance).not.toContain('generate_image');
  expect(guidance).not.toContain('nothing_to_add');
  expect(guidance).toContain('poll');

  const single = await render(['read', 'codemode']);

  expect(single).toContain('except codemode, which is a direct call only.');
  expect(directOnlyNames(single)).toEqual(['codemode']);

  const withLoaded = await render(['read', 'codemode', 'claude_artifact', 'ask']);

  expect(directOnlyNames(withLoaded)).toEqual(['codemode', 'claude_artifact', 'ask']);
  expect(await render(['read'])).toBeUndefined();
});

it('names the owner’s tools a script can call before a search loads them', async () => {
  const todos = schemaTool('todos', 'Keep todos.', { deferred: true });
  const council = schemaTool('council', 'Ask a council.', { deferred: true });

  expect(await render(['read', 'codemode'], [READ, todos, council])).toContain(
    'Scripts can call todos without a tool_search first.',
  );
  expect(await render(['read', 'codemode'], [READ, council])).not.toContain(
    'without a tool_search',
  );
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

it('says what offered tools resolve to in scripts and names the namespaces only scripts can call', async () => {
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

  expect(text).toContain('`tools.bash()` to `{ output?, exitCode? }`');
  expect(text).toContain('- docs: Project documentation.');
  expect(text).not.toContain('edit');
});
