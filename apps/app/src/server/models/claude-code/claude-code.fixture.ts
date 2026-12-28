import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { closeClaudeProcesses } from '@earendil-works/pi-claude-code/src/claude-cli.ts';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod/mini';

import type { ApplicationModelsOptions } from '~/server/models/model-runtime';

const SIGNED_IN = { loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' };

const StepSchema = z.object({
  kind: z.enum(['auth', 'models', 'worker', 'query', 'word', 'answered']),
  at: z.optional(z.number()),
});

export const CLAUDE_CODE_MODEL = 'claude-opus-5-5';
export const NEWER_CLAUDE_MODEL = 'claude-opus-5-6';

const LISTED = [
  {
    value: 'opus[1m]',
    resolvedModel: `${NEWER_CLAUDE_MODEL}[1m]`,
    displayName: 'Opus (1M context)',
    description: 'Opus 5.6 with 1M context',
    supportsEffort: true,
    supportedEffortLevels: ['low', 'medium', 'high'],
    supportsAdaptiveThinking: true,
  },
];

// oxlint-disable-next-line visor/comments -- runs as its own program, so it can't import from here
/**
 * Claude Code's side of its stream-json protocol. It calls a tool once per round the last message
 * asks for, as in "3 rounds", then answers. "Ending early" sends those calls with `end_turn`.
 */
const worker = (log: string, login: string, answerMs: number) => `
import { appendFileSync, readFileSync } from 'node:fs';
import readline from 'node:readline';

const say = (value) => process.stdout.write(JSON.stringify(value) + '\\n');
const step = (kind) =>
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ kind, at: performance.timeOrigin + performance.now() }) + '\\n');
const usage = { input_tokens: 3, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
let wanted = 0;
let rounds = 0;
let early = false;
let queries = 0;

step('worker');

for await (const line of readline.createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const frame = JSON.parse(line);

  if (frame.type === 'control_request') {
    step('models');
    say({
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: frame.request_id,
        response: { models: ${JSON.stringify(LISTED)} },
      },
    });
    continue;
  }

  const blocks = frame.message.content;
  const uuids = { user_message_uuids: [frame.uuid] };

  if (frame.type === 'assistant') {
    rounds += blocks.some((block) => block.type === 'tool_use') ? 1 : 0;
    continue;
  }

  const text = blocks.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join(' ');

  if (text) {
    wanted = Number(/(\\d+) rounds/.exec(text)?.[1] ?? 0);
    rounds = 0;
    early = text.includes('ending early');
  }

  if (frame.shouldQuery === false) {
    say({ type: 'result', num_turns: 0, ...uuids });
    continue;
  }

  step('query');

  const id = 'answer-' + process.pid + '-' + (queries += 1);

  if (!JSON.parse(readFileSync(${JSON.stringify(login)}, 'utf8')).loggedIn) {
    const content = [{ type: 'text', text: 'Not logged in. Please run /login' }];

    say({ type: 'assistant', error: 'authentication_failed', message: { id, role: 'assistant', content, usage } });
    say({ type: 'result', subtype: 'success', is_error: true, usage, ...uuids });
    continue;
  }

  const calls = rounds < wanted;
  const block = calls
    ? { type: 'tool_use', id: 'call-' + id, name: 'mcp__pi__read', input: { path: 'chamber-' + rounds + '.txt' } }
    : { type: 'text', text: /Say "(.+?)"/.exec(text)?.[1] ?? 'Every chamber is open.' };
  const delta = calls
    ? { type: 'input_json_delta', partial_json: JSON.stringify(block.input) }
    : { type: 'text_delta', text: block.text };
  const stop_reason = calls && !early ? 'tool_use' : 'end_turn';

  for (const event of [
    { type: 'message_start', message: { id, role: 'assistant', content: [], usage } },
    { type: 'content_block_start', index: 0, content_block: calls ? { ...block, input: {} } : { ...block, text: '' } },
    { type: 'content_block_delta', index: 0, delta },
  ]) say({ type: 'stream_event', event });

  if (!calls) {
    step('word');
    await Bun.sleep(${answerMs});
  }

  for (const event of [
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason }, usage },
    { type: 'message_stop' },
  ]) say({ type: 'stream_event', event });

  step('answered');
  say({ type: 'assistant', message: { id, role: 'assistant', content: [block], stop_reason, usage } });
  say({ type: 'result', subtype: calls ? 'error_max_turns' : 'success', is_error: calls, usage, ...uuids });
}
`;

export const installFakeClaude = async ({ statusMs = 0, answerMs = 0 } = {}) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-fake-claude-'));

  const [command, script, log, login] = ['claude', 'worker.mjs', 'steps', 'login'].map((name) =>
    join(directory, name),
  );

  const previous = process.env.PI_CLAUDE_CODE_COMMAND;

  const signIn = (loggedIn: boolean) =>
    writeFile(login, JSON.stringify(loggedIn ? SIGNED_IN : { loggedIn }));

  await Promise.all([
    writeFile(log, ''),
    signIn(true),
    writeFile(script, worker(log, login, answerMs)),
    writeFile(
      command,
      `#!/bin/sh
if [ "$1" = auth ]; then
  echo '{"kind":"auth"}' >> '${log}'
  ${statusMs ? `sleep ${statusMs / 1000}` : ':'}
  exec cat '${login}'
fi
exec '${process.execPath}' '${script}'
`,
    ),
  ]);
  await chmod(command, 0o755);
  process.env.PI_CLAUDE_CODE_COMMAND = command;

  const steps = async () =>
    (await readFile(log, 'utf8'))
      .split('\n')
      .filter(Boolean)
      .map((line) => StepSchema.parse(JSON.parse(line)));

  const count = async (kind: z.infer<typeof StepSchema>['kind']) =>
    (await steps()).filter((step) => step.kind === kind).length;

  return {
    signIn,
    answerStatus: (text: string) => writeFile(login, text),
    steps,
    count,
    listed: () => eventually(() => count('models')),
    forget: () => writeFile(log, ''),
    close: async () => {
      if (previous === undefined) delete process.env.PI_CLAUDE_CODE_COMMAND;
      else process.env.PI_CLAUDE_CODE_COMMAND = previous;

      await closeClaudeProcesses();
      await rm(directory, { recursive: true, force: true });
    },
  };
};

export const claudeCodeModels: ApplicationModelsOptions = {
  readGlobalSettings: () => ({
    defaultProvider: 'claude-code',
    defaultModel: CLAUDE_CODE_MODEL,
  }),
};
