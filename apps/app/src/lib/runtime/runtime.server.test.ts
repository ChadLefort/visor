import { afterEach, expect, it } from 'bun:test';
import { join } from 'node:path';

import { childHome, removeChildHomes, runBun } from '../processes/bun-child.fixture';

afterEach(removeChildHomes);

it('imports without opening a profile and shares one process lock through reloads', async () => {
  const directory = await childHome('pi-runtime-');
  const moduleUrl = new URL('./runtime.server.ts', import.meta.url).href;
  const ownerUrl = new URL('../../server/auth/owner-store.ts', import.meta.url).href;

  const { status, stdout, output } = await runBun(
    [
      '--eval',
      `
      import { existsSync } from 'node:fs';
      const first = await import(${JSON.stringify(`${moduleUrl}?first`)});
      if (existsSync(process.env.VISOR_DATABASE)) throw new Error('Import opened SQLite.');
      const { bootstrapOwner } = await import(${JSON.stringify(ownerUrl)});
      await bootstrapOwner({database:process.env.VISOR_DATABASE,origin:'http://127.0.0.1:4310'}, {
        username:'fixture.owner',name:'Fixture Owner',email:'owner@example.invalid',password:'fixture-only-password'
      });
      const second = await import(${JSON.stringify(`${moduleUrl}?second`)});
      const reload = await import(${JSON.stringify(`${moduleUrl}?reload`)});
      const opening = second.getRuntime();
      if (opening !== reload.getRuntime()) throw new Error('HMR created a second initializer.');
      const [a,b] = await Promise.all([opening,reload.getRuntime()]);
      if (a !== b) throw new Error('HMR created another harness.');
      if (!existsSync(process.env.VISOR_DATABASE + '.lock')) throw new Error('Missing ownership lock.');
      if ((await a.app.dashboard()).tickets.length !== 0) throw new Error('Startup admitted a ticket without Start.');
      await Promise.all([second.closeRuntime(),reload.closeRuntime()]);
      if (existsSync(process.env.VISOR_DATABASE + '.lock')) throw new Error('Ownership lock leaked.');
      let refused = false;
      try { await reload.getRuntime(); } catch { refused = true; }
      if (!refused) throw new Error('Runtime reopened during shutdown.');
      console.log('runtime-lifecycle-ok');
    `,
    ],
    {
      PATH: process.env.PATH,
      HOME: directory,
      VISOR_DATABASE: join(directory, 'profile/agent.sqlite'),
    },
  );

  expect(status, output).toBe(0);
  expect(stdout).toContain('runtime-lifecycle-ok');
});

it('cannot publish or reopen an initializer after shutdown, even if the listener hook fails', async () => {
  const directory = await childHome('pi-runtime-stop-');
  const moduleUrl = new URL('./runtime.server.ts', import.meta.url).href;
  const ownerUrl = new URL('../../server/auth/owner-store.ts', import.meta.url).href;

  const { status, stdout, output } = await runBun(
    [
      '--eval',
      `
      import { existsSync } from 'node:fs';
      const { bootstrapOwner } = await import(${JSON.stringify(ownerUrl)});
      await bootstrapOwner({database:process.env.VISOR_DATABASE,origin:'http://127.0.0.1:4310'}, {
        username:'fixture.owner',name:'Fixture Owner',email:'owner@example.invalid',password:'fixture-only-password'
      });
      const runtime = await import(${JSON.stringify(moduleUrl)});
      runtime.onRuntimeClose(() => { throw new Error('fixture listener failure'); });
      const opening = runtime.getRuntime();
      const closing = runtime.closeRuntime();
      let initialized = false;
      await opening.then(() => { initialized = true; }, () => {});
      if (initialized) throw new Error('Cancelled startup initialized.');
      await closing.then(() => { throw new Error('Listener failure disappeared.'); }, () => {});
      if (existsSync(process.env.VISOR_DATABASE + '.lock')) throw new Error('Shutdown released before cleanup.');
      let published = false;
      try { runtime.getRuntimeConfig(); published = true; } catch {}
      if (published) throw new Error('Cancelled startup published configuration.');
      let reopened = false;
      await runtime.getRuntime().then(() => { reopened = true; }, () => {});
      if (reopened) throw new Error('Stopped runtime reopened.');
      console.log('runtime-startup-cancellation-ok');
    `,
    ],
    {
      PATH: process.env.PATH,
      HOME: directory,
      VISOR_DATABASE: join(directory, 'profile/agent.sqlite'),
    },
  );

  expect(status, output).toBe(0);
  expect(stdout).toContain('runtime-startup-cancellation-ok');
});

const failedDrainScript = (failure: string) => {
  const moduleUrl = new URL('./runtime.server.ts', import.meta.url).href;
  const ownerUrl = new URL('../../server/auth/owner-store.ts', import.meta.url).href;

  return `
        import assert from 'node:assert/strict';
        import { existsSync } from 'node:fs';
        const { bootstrapOwner } = await import(${JSON.stringify(ownerUrl)});
        await bootstrapOwner({database:process.env.VISOR_DATABASE,origin:'http://127.0.0.1:4310'}, {
          username:'fixture.owner',name:'Fixture Owner',email:'owner@example.invalid',password:'fixture-only-password'
        });
        const entry = await import(${JSON.stringify(moduleUrl)});
        const runtime = await entry.getRuntime();
        const appClose = runtime.app.close;
        const fail = async () => { throw new Error('fixture drain failure'); };
        if (${JSON.stringify(failure)} === 'listener') entry.onRuntimeClose(fail);
        if (${JSON.stringify(failure)} === 'api') runtime.api.close = fail;
        if (${JSON.stringify(failure)} === 'application') runtime.app.close = fail;
        const closing = entry.closeRuntime();
        assert.equal(entry.closeRuntime(), closing);
        await assert.rejects(closing, /close cleanly/);
        assert(existsSync(process.env.VISOR_DATABASE + '.lock'), 'Failed drain released ownership.');
        await assert.rejects(entry.getRuntime(), /shutting down/);
        assert.throws(entry.getRuntimeConfig);
        await appClose();
        await runtime.profile.close();
        console.log('runtime-failed-drain-retained-ok');
      `;
};

it.each(['listener', 'api', 'application'])(
  'retains the owned profile after a failed %s drain and cannot reopen',
  async (failure) => {
    const directory = await childHome('pi-runtime-drain-');

    const { status, stdout, output } = await runBun(
      ['--no-install', '--eval', failedDrainScript(failure)],
      {
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        HOME: directory,
        USERPROFILE: directory,
        VISOR_DATABASE: join(directory, 'profile/agent.sqlite'),
      },
    );

    expect(status, output).toBe(0);
    expect(stdout).toContain('runtime-failed-drain-retained-ok');
  },
);

it('keeps the runtime running when a stop during startup cannot release the profile', async () => {
  const directory = await childHome('pi-runtime-startup-retained-');
  const moduleUrl = new URL('./runtime.server.ts', import.meta.url).href;
  const ownerUrl = new URL('../../server/auth/owner-store.ts', import.meta.url).href;

  const profileUrl = new URL('../../server/auth/profiles/prepared-profile.ts', import.meta.url)
    .href;

  const { status, stdout, output } = await runBun(
    [
      '--no-install',
      '--eval',
      `
      import assert from 'node:assert/strict';
      import { existsSync } from 'node:fs';
      const { bootstrapOwner } = await import(${JSON.stringify(ownerUrl)});
      await bootstrapOwner({database:process.env.VISOR_DATABASE,origin:'http://127.0.0.1:4310'}, {
        username:'fixture.owner',name:'Fixture Owner',email:'owner@example.invalid',password:'fixture-only-password'
      });
      const { prepareLocalProfile } = await import(${JSON.stringify(profileUrl)});
      const profile = await prepareLocalProfile({ database: process.env.VISOR_DATABASE });
      const close = profile.close;
      profile.close = async () => { throw new Error('fixture profile close failure'); };
      const runtime = await import(${JSON.stringify(moduleUrl)});
      const opening = runtime.getRuntime({ profile });
      const closing = runtime.closeRuntime();
      await assert.rejects(opening);
      await assert.rejects(closing, /close cleanly/);
      assert(existsSync(process.env.VISOR_DATABASE + '.lock'), 'Failed startup cleanup released ownership.');
      const ended = await Promise.race([
        runtime.runtimeEnded().then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 200)),
      ]);
      assert.equal(ended, false, 'A startup that kept ownership ended the runtime.');
      await close();
      console.log('runtime-startup-retained-ok');
    `,
    ],
    {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      HOME: directory,
      USERPROFILE: directory,
      VISOR_DATABASE: join(directory, 'profile/agent.sqlite'),
    },
  );

  expect(status, output).toBe(0);
  expect(stdout).toContain('runtime-startup-retained-ok');
});
