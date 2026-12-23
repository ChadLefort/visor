import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { genericProvider } from './generic-provider';

const repository = mkdtempSync(join(tmpdir(), 'visor-generic-'));

afterAll(() => rmSync(repository, { recursive: true, force: true }));

const servicesWith = (contents: object) => {
  writeFileSync(join(repository, 'package.json'), JSON.stringify(contents));

  return genericProvider.services(repository).map(({ id }) => id);
};

test('only a repository that depends on Astro can run its dev server', () => {
  expect(genericProvider.services(repository)).toEqual([]);
  expect(servicesWith({ scripts: { dev: 'vite' }, dependencies: { vite: '8.0.0' } })).toEqual([]);
  expect(servicesWith({ dependencies: { astro: '7.0.0' } })).toEqual(['astro-site']);
  expect(servicesWith({ devDependencies: { astro: '7.0.0' } })).toEqual(['astro-site']);
});
