import { expect, test } from 'bun:test';

import { strictArguments } from './arguments';

const OPTIONS = { root: { type: 'string' }, share: { type: 'boolean' } } as const;

const parse = (args: string[], positionals = false) =>
  strictArguments({
    args,
    options: OPTIONS,
    invalid: 'Invalid.',
    unknown: 'Unknown.',
    positionals,
  });

test('reads the options a command takes', () => {
  expect(parse(['--root', '/a', '--share'])).toEqual({
    values: { root: '/a', share: true },
    positionals: [],
  });
  expect(parse(['--root=/a', 'file'], true)).toEqual({
    values: { root: '/a' },
    positionals: ['file'],
  });
});

test('refuses unknown, repeated, missing and malformed options', () => {
  expect(() => parse(['--port', '1'])).toThrow('Unknown.');

  for (const args of [
    ['--root'],
    ['--root', '--share'],
    ['--root', '/a', '--root', '/b'],
    ['--share', '--share'],
    ['--share=true'],
    ['--root', ''],
    ['--root', '/a\n'],
    ['file'],
  ]) {
    expect(() => parse(args)).toThrow('Invalid.');
  }

  expect(() => parse(['bad\u0007'], true)).toThrow('Invalid.');
});

test('throws the error class the command reports', () => {
  class CommandError extends Error {}

  expect(() =>
    strictArguments({ args: ['-x'], options: {}, invalid: 'Bad.', error: CommandError }),
  ).toThrow(CommandError);
});
