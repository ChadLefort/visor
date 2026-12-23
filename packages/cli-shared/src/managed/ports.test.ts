import { afterEach, expect, it } from 'bun:test';

import { isListening } from './ports';

const servers: { stop: () => void }[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
});

const listen = () => {
  const server = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });

  servers.push(server);

  return server.port;
};

const closedPort = () => {
  const server = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });
  const { port } = server;

  server.stop();

  return port;
};

it('tells a listening port from a closed one', async () => {
  expect(await isListening(listen())).toBe(true);
  expect(await isListening(closedPort())).toBe(false);
});
