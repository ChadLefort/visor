import { expect, it } from 'bun:test';

import { ownChild, runChild } from './process';

it("answers a child's output, or fails with its end and its name", async () => {
  const options = { cwd: import.meta.dir, env: process.env };

  expect(await runChild('Echo', [process.execPath, '-e', 'console.log("hello")'], options)).toBe(
    'hello\n',
  );

  const failing = runChild(
    'The probe',
    [process.execPath, '-e', 'console.log("out"); console.error("err"); process.exit(3)'],
    options,
  );

  await expect(failing).rejects.toThrow('The probe failed:\nout\nerr');
});

it('awaits a child that needs SIGKILL and makes stop idempotent', async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      '-e',
      `process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000)`,
    ],
    { detached: true, stdout: 'pipe' },
  );

  for await (const _ of child.stdout) break;

  const stop = ownChild(child, 25);
  const stopping = stop();

  expect(stop()).toBe(stopping);
  await stopping;
  expect(child.signalCode).toBe('SIGKILL');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  it(`cleans owned children before exiting on ${signal}`, async () => {
    const source = `
      import { ownChild, withSignalCleanup } from ${JSON.stringify(import.meta.dir + '/process.ts')};
      await withSignalCleanup(async () => {
        const child = Bun.spawn([process.execPath, '-e', "process.on('SIGTERM', () => { setTimeout(() => { console.log('stopped'); process.exit(0); }, 30); }); console.log('ready'); setInterval(() => {}, 1000)"], { detached: true, stdout: 'inherit' });
        ownChild(child);
        await child.exited;
      });
    `;

    const probe = Bun.spawn([process.execPath, '-e', source], { stdout: 'pipe', stderr: 'pipe' });
    const reader = probe.stdout.getReader();
    const ready = await reader.read();

    expect(new TextDecoder().decode(ready.value)).toContain('ready');
    probe.kill(signal);

    const output = await new Response(
      new ReadableStream({
        async start(controller) {
          for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
            controller.enqueue(chunk.value);
          }

          controller.close();
        },
      }),
    ).text();

    expect(await probe.exited).toBe(signal === 'SIGINT' ? 130 : 143);
    expect(output).toContain('stopped');
  });
}
