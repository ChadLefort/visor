import { expect, it } from 'bun:test';

import { defineTool } from '@earendil-works/pi-durable';
import { obj, str } from '@earendil-works/pi-schema';

import { textOutput } from '@/server/tools/text-output';

import { visorTools } from './tools';

const caller = {
  harness: () => ({ snapshot: async () => undefined, commit: async () => undefined }) as never,
  chatFor: async () => 42 as never,
};

const named = (name: string, execute: Parameters<typeof defineTool>[0]['execute']) =>
  defineTool({
    name,
    description: `Does ${name}.`,
    parameters: obj({ query: str({ minLength: 1 }) }),
    replay: 'safe',
    execute,
  } as never);

const call = { signal: new AbortController().signal, request: undefined };
const listed = (...tools: ReturnType<typeof named>[]) => visorTools(() => tools, caller).tools();

it("lists what acts on the owner's things, and not a harness's own tools or a workflow's", async () => {
  const tools = await listed(
    named('web_search', async () => textOutput('')),
    named('voice_note', async () => textOutput('')),
    named('bash', async () => textOutput('')),
    named('checklist', async () => textOutput('')),
  );

  expect(tools.map(({ name }) => name)).toEqual(['web_search', 'voice_note']);
});

it("runs a tool in the chat the call resolves to, and says what a tool can't have of a call", async () => {
  const [inChat, wantsMore] = await listed(
    named('voice_note', async (_args, api) => textOutput(`in ${String(api.conversationId)}`)),
    named('web_fetch', async (_args, api) => textOutput(String(api.output))),
  );

  expect(await inChat?.run({}, call)).toEqual({
    content: [{ type: 'text', text: 'in 42' }],
    isError: false,
  });

  expect(await wantsMore?.run({}, call)).toEqual({
    content: [{ type: 'text', text: "This tool can't run from an MCP call." }],
    isError: true,
  });
});
