import { expect, test } from 'bun:test';

import { DEMO_USAGE, demoArguments } from './arguments';

const DEMO = new URL('../dev-demo.ts', import.meta.url).pathname;

// A demo that failed to stop stays headless and off the owner's port 3142, and its Ctrl-C cleanup
// runs at the timeout.
const run = async (...args: string[]) => {
  const child = Bun.spawn([process.execPath, DEMO, ...args, '--no-open', '--port', '0'], {
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 10_000,
    killSignal: 'SIGINT',
  });

  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);

  return { code, stdout, stderr };
};

test('reads the demo options, with 3142 as the default port', () => {
  expect(demoArguments([])).toMatchObject({ open: true, jira: true, chrome: true, port: 3142 });
  expect(demoArguments(['--no-open', '--no-jira', '--no-chrome', '--port', '3150'])).toMatchObject({
    open: false,
    jira: false,
    chrome: false,
    port: 3150,
  });
  expect(demoArguments(['--now', '2026-03-02T09:30:00Z'])).toMatchObject({
    now: Date.parse('2026-03-02T09:30:00Z'),
  });
  expect(() => demoArguments(['--now', 'soon'])).toThrow('The time must be');
  expect(demoArguments(['--clock', '2036-03-03T09:30:00Z'])).toMatchObject({
    clock: Date.parse('2036-03-03T09:30:00Z'),
  });
  expect(() => demoArguments(['--clock', 'soon'])).toThrow('The time must be');
  expect(demoArguments(['-h'])).toEqual({ help: true });
  expect(() => demoArguments(['--nope'])).toThrow('Unknown demo option.');
  expect(() => demoArguments(['--port'])).toThrow('Invalid demo options.');
  expect(() => demoArguments(['--port', 'abc'])).toThrow('The port must be a number');
  expect(() => demoArguments(['--port', '65536'])).toThrow('The port must be a number');
  expect(demoArguments(['--port', '0'])).toMatchObject({ port: 0 });
  expect(() => demoArguments(['--split-parts', '--linked'])).toThrow('needs --linked');
  expect(() => demoArguments(['--e2e-tests'])).toThrow('need --linked');
  expect(() => demoArguments(['--vm-chat'])).toThrow('needs --sealed');
  expect(() => demoArguments(['--sidebar-story'])).toThrow('needs --sealed');
  expect(() => demoArguments(['--rex-fixture', '--sealed'])).toThrow(
    'A sealed demo reaches no Rex',
  );
});

test('help prints the usage and unknown flags fail with it, without starting a demo', async () => {
  for (const flag of ['--help', '-h']) {
    const help = await run(flag);

    expect(help.code).toBe(0);
    expect(help.stdout.trim()).toBe(DEMO_USAGE);
  }

  const unknown = await run('--nope');

  expect(unknown.code).toBe(2);
  expect(unknown.stderr).toContain(`Unknown demo option.\n\n${DEMO_USAGE}`);
  expect(unknown.stdout).toBe('');
});
