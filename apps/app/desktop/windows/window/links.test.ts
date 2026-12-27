import { expect, test } from 'bun:test';

import { createLinks } from './links';

const home = { name: 'WSL: Ubuntu', url: 'http://127.0.0.1:3141' };
const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };

test('an instance linked while the window is open loads in it, and other links leave it', async () => {
  const did: string[] = [];
  let saved = [home];

  const links = createLinks({
    home: home.url,
    instances: saved,
    readInstances: async () => saved,
    changed: (instances) => did.push(`knows ${instances.map(({ name }) => name).join(' and ')}`),
    load: (url) => did.push(`load ${url}`),
    openExternal: (url) => did.push(`browser ${url}`),
  });

  await links.open(`${tower.url}/`);

  saved = [home, tower];

  await links.open('https://example.com/');
  await links.open(`${tower.url}/`);
  await links.open('javascript:alert(1)');

  expect(did).toEqual([
    `browser ${tower.url}/`,
    'browser https://example.com/',
    'knows WSL: Ubuntu and Tower',
    `load ${tower.url}/`,
  ]);
  expect(links.instances()).toEqual([home, tower]);
});
