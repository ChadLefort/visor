// fallow-ignore-file unused-file -- Run with bun test by isolation.test.ts, through the preload.
import { expect, test } from 'bun:test';

test('sees none of the owner visor variables its parent had', () => {
  const child = Bun.spawnSync([
    '/bin/sh',
    '-c',
    'printf "%s|%s|%s" "$VISOR_CLI_PATH" "$VISOR_CLI_ENTRY" "$VISOR_CLI_OUT"',
  ]);

  expect([
    process.env.VISOR_CLI_PATH,
    process.env.VISOR_CLI_ENTRY,
    process.env.VISOR_CLI_OUT,
  ]).toEqual([undefined, undefined, undefined]);
  expect(child.stdout.toString()).toBe('||');
});
