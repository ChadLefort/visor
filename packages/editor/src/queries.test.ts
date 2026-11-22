import { afterEach, expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';

import { codeFileOptions, shownCodeFileOptions } from './queries';

const realFetch = globalThis.fetch;
const FILE = { path: 'src/app.ts', size: 26, text: 'export const answer = 42;\n', revision: 'r1' };

afterEach(() => {
  globalThis.fetch = realFetch;
});

// The theme each read of the file asked for, if any.
const watchReads = () => {
  const themes: (string | null)[] = [];

  globalThis.fetch = (async (url: string) => {
    themes.push(new URL(url, 'http://visor.test').searchParams.get('theme'));

    return Response.json(FILE);
  }) as unknown as typeof fetch;

  return themes;
};

test('only the first read of a file being shown asks for its colors', async () => {
  const themes = watchReads();
  const client = new QueryClient();
  const shown = shownCodeFileOptions('/repo', FILE.path);

  await client.fetchQuery(shown);
  await client.fetchQuery({ ...shown, staleTime: 0 });
  await client.fetchQuery({ ...codeFileOptions('/repo', 'src/other.ts'), staleTime: 0 });

  expect(themes).toEqual([expect.any(String), null, null]);
});
