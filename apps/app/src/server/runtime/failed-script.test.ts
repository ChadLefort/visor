import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { HookApi, ToolHooks } from '@earendil-works/pi-durable';

import { failedScriptExtension } from './failed-script';

const hooks = failedScriptExtension.hooks?.[0]?.handlers as Partial<ToolHooks>;

const press = (node: string, status = 'ok') => ({
  id: 1,
  name: 'screen',
  args: JSON.stringify({ action: 'click', node }),
  status,
});

const after = async (name: string, isError: boolean, calls: ReturnType<typeof press>[]) => {
  const result = await hooks.afterTool?.(
    { type: 'toolCall', id: 'call-1', name, arguments: {} },
    { output: [{ type: 'text', text: 'Script failed' }], isError, details: { calls } },
    {} as HookApi,
    BACKGROUND_CONTEXT,
  );

  return result?.output?.map((block) => (block.type === 'text' ? block.text : '')).join('\n');
};

test('a script that fails partway says which of its calls ran, with their arguments', async () => {
  expect(
    await after('codemode', true, [press('button "Add"'), press('button "Pay"', 'error')]),
  ).toBe(
    [
      'Script failed',
      'What it had run by then, so go on from there rather than from the start:',
      String.raw`1. screen {"action":"click","node":"button \"Add\""} ok`,
      String.raw`2. screen {"action":"click","node":"button \"Pay\""} error`,
    ].join('\n'),
  );
});

test('a long script shows its last calls, and how many came before', async () => {
  const text = await after(
    'codemode',
    true,
    Array.from({ length: 30 }, (_unused, index) => press(`e${index}`)),
  );

  expect(text).toContain('... 10 earlier calls\n11. screen');
  expect(text).toContain('30. screen');
});

test('a script that worked, one whose first call failed, and other tools are left as they are', async () => {
  const calls = [press('e1'), press('e2')];

  expect(await after('codemode', false, calls)).toBeUndefined();
  expect(await after('codemode', true, calls.slice(1))).toBeUndefined();
  expect(await after('bash', true, calls)).toBeUndefined();
});
