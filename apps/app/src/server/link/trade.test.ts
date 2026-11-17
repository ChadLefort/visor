import { expect, test } from 'bun:test';

import { callToFile, type LinkOptions, type LinkState } from './trade';

// An unlinked state whose calls all get `status` back with a plain error.
const answering = (status: number): LinkState => ({
  options: {
    fetch: (async () => Response.json({ error: `Status ${status}.` }, { status })) as unknown,
  } as LinkOptions,
  now: Date.now,
  rejected: new Map(),
  running: Promise.resolve(),
});

const refusal = (status: number) =>
  callToFile(answering(status), 'https://mac.example.test', '/api/x', {}, '/nonexistent/file', {
    limit: 1024,
    timeoutMs: 1000,
  }).catch((error: unknown) => error);

test("a file refused for itself is final; a sign-in turned away while relinking isn't", async () => {
  for (const status of [404, 409, 413])
    expect(await refusal(status)).toMatchObject({ code: 'invalid-request' });

  for (const status of [400, 401, 403, 429, 500, 503])
    expect(await refusal(status)).toMatchObject({ code: 'unavailable' });
});
