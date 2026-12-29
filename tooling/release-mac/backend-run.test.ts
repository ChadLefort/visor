import { expect, test } from 'bun:test';
import { join } from 'node:path';

const CHECK = `
const { stopOnSignals } = await import(process.argv[1]);
stopOnSignals(async () => {
  await Bun.sleep(20);
  console.log('cleaned up');
});
console.log('ready');
setInterval(() => {}, 1000);
`;

test.each([
  ['SIGINT', 130],
  ['SIGTERM', 143],
] as const)(
  'a check stopped by %s cleans up, then exits as the signal would',
  async (signal, code) => {
    const check = Bun.spawn(
      [process.execPath, '--no-env-file', '-e', CHECK, join(import.meta.dir, 'backend-run.ts')],
      { stdout: 'pipe', stderr: 'inherit' },
    );

    try {
      const output = check.stdout.pipeThrough(new TextDecoderStream()).getReader();

      expect((await output.read()).value).toBe('ready\n');
      check.kill(signal);
      expect((await output.read()).value).toBe('cleaned up\n');
      expect(await check.exited).toBe(code);
    } finally {
      check.kill('SIGKILL');
    }
  },
);
