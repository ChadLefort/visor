import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import { singleQuote } from '@visor/shared/terminal/shell-quote';

import { createConfinement } from '~/server/files/confinement';
import { createSandboxedCodingTools } from '~/server/sandbox/tools';

import { vmExecution } from './execution';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const setup = async ({ outside = false } = {}) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'vm-exec-')));
  const folder = join(root, 'vm');
  const binary = join(root, 'visor');
  const record = join(root, 'request');

  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(folder, 'src'), { recursive: true });
  await Bun.write(
    binary,
    `#!/bin/sh\nprintf '%s ' "$@" > ${singleQuote(record)}.args\ncat > ${singleQuote(record)}\nprintf 'from the vm\\n'\nexit 5\n`,
  );
  await chmod(binary, 0o755);

  const named = process.env.VISOR_CLI_PATH;

  cleanup.push(async () => {
    if (named === undefined) delete process.env.VISOR_CLI_PATH;
    else process.env.VISOR_CLI_PATH = named;
  });
  process.env.VISOR_CLI_PATH = binary;

  const printed: string[] = [];

  const api = {
    conversationId: 'chat',
    env: new NodeExecutionEnv({ cwd: outside ? root : join(folder, 'src') }),
    snapshot: async () => ({ item: { kind: 'chat' } }),
    output: (text: string) => printed.push(text),
    retainedOutput: () => ({ text: printed.join(''), truncated: false }),
    diagnostic: () => {},
  } as unknown as ToolExecutionApi;

  const bash = createSandboxedCodingTools({
    confinement: createConfinement('/memory'),
    prepareWorkspace: (execution) => vmExecution(execution, folder),
  }).tools!.find((tool) => tool.name === 'bash')!;

  return {
    root,
    folder,
    record,
    printed,
    run: (command: string) => bash.execute({ command } as never, api, BACKGROUND_CONTEXT),
  };
};

const request = async (record: string) => ({
  args: (await Bun.file(`${record}.args`).text()).trim(),
  input: await Bun.file(record).json(),
});

test("a command goes to its chat's VM through visor vm exec, with its exit status", async () => {
  const { folder, record, printed, run } = await setup();
  const command = 'printf "%s" "quoted \' value $(echo unchanged)"';

  const result = await run(command);

  expect(result.structuredOutput).toMatchObject({ exitCode: 5 });
  expect(printed.join('')).toContain('from the vm');
  expect(await request(record)).toEqual({
    args: 'vm exec',
    input: { folder, cwd: join(folder, 'src'), argv: ['bash', '-lc', command], detached: false },
  });
});

test('a command from outside the VM folder runs at its top', async () => {
  const { folder, record, run } = await setup({ outside: true });

  await run('pwd');

  expect((await request(record)).input.cwd).toBe(folder);
});
