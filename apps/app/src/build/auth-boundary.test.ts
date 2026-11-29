import { expect, it } from 'bun:test';

it('keeps the auth server, Drizzle schema, and owner secrets out of the browser auth client', async () => {
  const result = await Bun.build({
    entrypoints: [new URL('../web/auth/auth-client.ts', import.meta.url).pathname],
    target: 'browser',
  });

  expect(result.success).toBe(true);

  const source = (await Promise.all(result.outputs.map((output) => output.text()))).join('\n');

  for (const marker of [
    'durable_auth_user',
    'durable_secret',
    'bun:sqlite',
    'scrypt',
    'drizzleAdapter',
    'node:crypto',
    'fixture-only-long-password',
  ]) {
    expect(source).not.toContain(marker);
  }
});
