import { expect, it } from 'bun:test';

import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { turnLimits } from './limits';

const tools = (...names: string[]) => names.map((name) => ({ name }));

const call = (kind: string | undefined, over: { title?: string; command?: string } = {}) => ({
  id: 't1',
  title: over.title ?? 'A call',
  ...(kind ? { kind } : {}),
  ...(over.command ? { input: { command: over.command } } : {}),
});

it("leaves a chat with Visor's edit, write and shell tools unlimited", () => {
  expect(
    turnLimits(tools(TOOL_NAMES.read, TOOL_NAMES.edit, TOOL_NAMES.write, TOOL_NAMES.bash)),
  ).toBeUndefined();
});

it('holds a chat that reads and runs commands to commands that only read, and no file changes', () => {
  const limits = turnLimits(tools(TOOL_NAMES.read, TOOL_NAMES.bash));

  expect(limits?.note).toContain('run commands that only read');
  expect(limits?.refusal(call('execute', { command: 'git status' }))).toBeUndefined();
  expect(limits?.refusal(call('execute', { command: 'rm a.txt' }))).toContain('Visor refused');
  expect(limits?.refusal(call('execute'))).toContain("can't see that command");
  expect(limits?.refusal(call('edit'))).toBe("This chat's tools don't change files.");
  expect(limits?.refusal(call('delete'))).toBe("This chat's tools don't change files.");
});

it('holds a read-only chat to reading whatever tools it has', () => {
  const limits = turnLimits(
    tools(TOOL_NAMES.read, TOOL_NAMES.edit, TOOL_NAMES.write, TOOL_NAMES.bash),
    true,
  );

  expect(limits?.refusal(call('edit'))).toBe("This chat's tools don't change files.");
  expect(limits?.refusal(call('execute', { command: 'ls' }))).toBeUndefined();
});

it("reads the command from agy's own CommandLine field too", () => {
  const limits = turnLimits(tools(TOOL_NAMES.read, TOOL_NAMES.bash));

  expect(
    limits?.refusal({ id: 't1', title: 'ls', kind: 'execute', input: { CommandLine: 'rm a' } }),
  ).toContain('Visor refused');
});

it('refuses every command in a chat without the shell, while its file tools still let files change', () => {
  const limits = turnLimits(tools(TOOL_NAMES.read, TOOL_NAMES.edit));

  expect(limits?.refusal(call('execute', { command: 'ls' }))).toBe(
    "This chat's tools don't run commands.",
  );
  expect(limits?.refusal(call('edit'))).toBeUndefined();
});

it("lets a limited chat call its own Visor tools over MCP, and refuses calls it can't name", () => {
  const limits = turnLimits(tools(TOOL_NAMES.read, TOOL_NAMES.home_assistant));
  const without = turnLimits(tools(TOOL_NAMES.read));

  expect(limits?.refusal(call('other', { title: 'visor_home_assistant' }))).toBeUndefined();
  expect(without?.refusal(call('other', { title: 'visor_home_assistant' }))).toContain(
    "can't tell what that tool does",
  );
  expect(limits?.refusal(call(undefined, { title: 'browser_click' }))).toContain(
    "can't tell what that tool does",
  );
});
