import { afterEach, expect, spyOn, test } from 'bun:test';
import net from 'node:net';

import { openDemoApi, refuseSpawns } from './api.fixture';
import { createDemoSetup } from './setup';

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

test("a demo's refresh reads no login shell and leaves its environment as it was", async () => {
  const refused = refuseSpawns();
  const demo = await openDemoApi(() => ({ setup: createDemoSetup('http://127.0.0.1:9', true) }));
  const environment = { ...process.env };

  cleanups.push(refused.restore, demo.close);

  expect((await demo.request('/api/setup/refresh', {})).ok).toBe(true);
  expect({ ...process.env }).toEqual(environment);
  expect(refused.asked).toEqual([]);
});

test("a demo's permissions come from no process and no socket", async () => {
  const refused = refuseSpawns();
  const sockets = spyOn(net.Socket.prototype, 'connect');
  const demo = await openDemoApi(() => ({ setup: createDemoSetup('http://127.0.0.1:9', true) }));

  cleanups.push(refused.restore, () => sockets.mockRestore(), demo.close);

  const permissions = await (await demo.request('/api/setup/permissions')).json();

  expect(permissions).toContainEqual({ permission: 'local-network', granted: true });
  expect(refused.asked).toEqual([]);
  expect(sockets).not.toHaveBeenCalled();
});
