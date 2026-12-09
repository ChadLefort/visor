import { expect, it, spyOn } from 'bun:test';

import { DEMO_NOW } from '@visor/testing/demo/demo-clock';

import { startDemo } from './demo';

it.each([false, true])(
  'uses child readiness and exit status and retains the full log (exits=%s)',
  async (exits) => {
    const spawn = Bun.spawn.bind(Bun);

    let spawned: string[] = [];

    const intercepted = spyOn(Bun, 'spawn').mockImplementation((input) => {
      const command = Array.isArray(input) ? input : input.cmd;

      spawned = command;

      const port = command[command.indexOf('--port') + 1];

      return spawn(
        [
          process.execPath,
          '-e',
          `
      for (let index = 0; index < 100; index++) console.log('startup ' + index);
      if (${exits}) process.exit(3);
      console.log('Visor demo: http://127.0.0.1:${port}');
      process.on('SIGTERM', () => { process.stderr.write('last startup fragment'); process.exit(0); });
      setInterval(() => {}, 1000);
    `,
        ],
        { stdout: 'pipe', stderr: 'pipe', detached: true },
      ) as ReturnType<typeof Bun.spawn>;
    });

    const log: string[] = [];

    try {
      if (exits) await expect(startDemo(log)).rejects.toThrow("didn't start");
      else {
        const demo = await startDemo(log, { sealed: true });

        await demo.stop();
        expect(log).toContain('last startup fragment');
      }

      // Jira intake would poll through the idle measurement and resend the dashboard each time.
      expect(spawned).toContain('--no-jira');
      expect(spawned.includes('--sealed')).toBe(!exits);
      // On a clock of its own, so what's due and what's next read the same on every run.
      expect(spawned[spawned.indexOf('--clock') + 1]).toBe(DEMO_NOW);
      expect(log).toContain('startup 0');
      expect(log).toContain('startup 99');
    } finally {
      intercepted.mockRestore();
    }
  },
);
