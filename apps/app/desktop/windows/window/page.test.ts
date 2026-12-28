import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { appPage } from './page';

const tokens = { home: 'home-token', switching: 'switching-token' };

const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };

const withProfile = async (run: (profile: string) => Promise<void>) => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-page-'));

  try {
    await run(profile);
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
};

const save = (profile: string, settings: Record<string, unknown>) =>
  Bun.write(join(profile, 'local.json'), JSON.stringify({ version: 1, settings }));

const distroPage = (profile: string) =>
  appPage(
    {
      kind: 'wsl',
      offersNetwork: true,
      visor: {
        distro: 'Ubuntu-24.04',
        arch: 'x64',
        origin: 'http://127.0.0.1:3141',
        claimSession: async () => ({ claim: 'once' }),
        profile,
        ended: Promise.resolve(),
        onUpdateAsked: () => {},
        updateDownloaded: () => {},
        refuseUpdate: async () => {},
        stop: async () => {},
      },
    },
    tokens,
  );

const windowAt = (origin: string, preload: string) => {
  const window: Record<string, unknown> = { __electrobunSendToHost: () => {} };

  window.top = window;
  runInNewContext(preload, {
    window,
    crypto,
    URL,
    setTimeout: () => 0,
    location: { origin, href: `${origin}/` },
    self: { origin },
  });

  return window;
};

test('the distro’s own page controls the app under the distro’s name, beside its linked instances', () =>
  withProfile(async (profile) => {
    await save(profile, { instances: [tower] });

    const page = await distroPage(profile);

    expect(page.title).toBe('Visor - WSL: Ubuntu-24.04');
    expect(page.instances).toEqual([
      { name: 'WSL: Ubuntu-24.04', url: 'http://127.0.0.1:3141', icon: 'ubuntu' },
      tower,
    ]);
    expect(page.preload).toContain(tokens.home);

    const home = windowAt(page.home, page.preload);
    const linked = windowAt(tower.url, page.preload);

    expect(home.visorEditor).toMatchObject({ origins: [page.home] });
    expect(home.visorDesktop).toHaveProperty('connectNetwork');
    expect(linked.visorEditor).toBeUndefined();
    expect(linked.visorDesktop).not.toHaveProperty('connectNetwork');
  }));

test('an instance named and linked while the window is open shows up, and can switch back', () =>
  withProfile(async (profile) => {
    const page = await distroPage(profile);

    await save(profile, { instanceName: 'Studio', instances: [tower] });

    const instances = await page.readInstances();

    expect(instances).toEqual([{ name: 'Studio', url: page.home, icon: 'ubuntu' }, tower]);
    expect(windowAt(tower.url, page.preload).visorDesktop).toBeUndefined();

    const linked = page.linkedPreload(instances);

    expect(windowAt(tower.url, linked).visorDesktop).toHaveProperty('switchInstance');
    expect(linked).not.toContain(tokens.home);
  }));

test('a Visor on another computer never gets the token that controls this app', async () => {
  const page = await appPage({ kind: 'visor', url: 'https://studio:3142' }, tokens);

  expect(page.url).toBe('https://studio:3142/');
  expect(page.preload).toContain(tokens.switching);
  expect(page.preload).not.toContain(tokens.home);
});
