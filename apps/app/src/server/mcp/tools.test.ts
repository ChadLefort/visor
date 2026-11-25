import { expect, it } from 'bun:test';

import { defineTool } from '@earendil-works/pi-durable';
import { obj, str } from '@earendil-works/pi-schema';

import { textOutput } from '@/server/tools/text-output';

import { visorTools } from './tools';

// A call has no chat of its own to read.
const caller = {
  harness: () => ({ snapshot: async () => undefined, commit: async () => undefined }) as never,
  root: () => ({ id: 'root' as never }),
};

const named = (name: string, execute: Parameters<typeof defineTool>[0]['execute']) =>
  defineTool({
    name,
    description: `Does ${name}.`,
    parameters: obj({ query: str({ minLength: 1 }) }),
    replay: 'safe',
    execute,
  } as never);

const search = named('web_search', async (args: { query: string }) =>
  textOutput(`found ${args.query}`),
);

const speech = named('voice_note', async () => textOutput('spoken'));
const shell = named('bash', async () => textOutput('ran'));
const todos = named('todo_list', async (_args, api) => textOutput(String(api.conversationId)));

const listed = (...tools: ReturnType<typeof named>[]) => visorTools(() => tools, caller).tools();

it("lists the owner's tools, and not a chat's, a harness's own or a workflow's", async () => {
  const tools = await listed(search, speech, shell, todos);

  expect(tools.map(({ name }) => name)).toEqual(['web_search', 'todo_list']);
});

it('runs a tool for a call with no chat of its own, and says one that needs a chat needs one', async () => {
  const [web, list] = await listed(search, todos);

  expect(await web?.run({ query: 'cats' }, new AbortController().signal)).toEqual({
    content: [{ type: 'text', text: 'found cats' }],
    isError: false,
  });

  expect((await list?.run({}, new AbortController().signal))?.isError).toBe(false);

  const [chatty] = await listed(
    named('web_fetch', async (_args, api) => textOutput(String(api.output))),
  );

  expect(await chatty?.run({}, new AbortController().signal)).toEqual({
    content: [{ type: 'text', text: 'This tool needs a Visor chat.' }],
    isError: true,
  });
});
