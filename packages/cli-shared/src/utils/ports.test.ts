import { afterEach, expect, it } from 'bun:test';

import { isListening, listeningScript } from './ports';

const servers: { stop: () => void }[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
});

const listen = () => {
  const server = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });

  servers.push(server);

  return server.port;
};

// A port that was just free, so nothing answers on it.
const closedPort = () => {
  const server = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });
  const { port } = server;

  server.stop();

  return port;
};

const runScript = async (script: string) =>
  Bun.spawn([process.execPath, '-e', script], { stdout: 'ignore', stderr: 'ignore' }).exited;

it('tells a listening port from a closed one', async () => {
  expect(await isListening(listen())).toBe(true);
  expect(await isListening(closedPort())).toBe(false);
});

it('checks every port once from inside a container, or waits for them', async () => {
  const open = listen();
  const closed = closedPort();

  expect(await runScript(listeningScript([open]))).toBe(0);
  expect(await runScript(listeningScript([open, closed]))).toBe(1);
  expect(await runScript(listeningScript([closed], 700))).toBe(1);
});
