import { expect, test } from 'bun:test';

import { ShellCommandInputSchema } from './shell-command';

const input = { command: 'printf hello', shared: true, requestId: crypto.randomUUID() };

test('shell requests require a command, sharing choice and retry id without execution overrides', () => {
  expect(ShellCommandInputSchema.parse(input)).toEqual(input);
  expect(ShellCommandInputSchema.parse({ ...input, shared: false }).shared).toBe(false);

  for (const invalid of [
    { ...input, command: '' },
    { ...input, command: '   ' },
    { ...input, command: 'x'.repeat(20_001) },
    { ...input, shared: 'false' },
    { ...input, requestId: 'bad' },
    { ...input, cwd: '/other' },
    { command: input.command, requestId: input.requestId },
  ]) {
    expect(ShellCommandInputSchema.safeParse(invalid).success).toBe(false);
  }
});
