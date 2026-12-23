import { createConnection, createServer } from 'node:net';

const bindable = (port: number, host: string) =>
  new Promise<boolean>((resolve) => {
    const server = createServer();

    // A host without IPv6 can't conflict on it.
    server.once('error', (error: NodeJS.ErrnoException) => resolve(error.code === 'EAFNOSUPPORT'));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });

export const isPortFree = async (port: number) => {
  for (const host of ['127.0.0.1', '0.0.0.0', '::1', '::']) {
    if (!(await bindable(port, host))) return false;
  }

  return true;
};

export const isListening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port });

    const done = (value: boolean) => {
      socket.destroy();
      resolve(value);
    };

    socket.setTimeout(500);
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });

export const waitUntilListening = async (port: number, timeoutMs: number) => {
  for (const deadline = Date.now() + timeoutMs; !(await isListening(port)); await Bun.sleep(500)) {
    if (Date.now() > deadline) return false;
  }

  return true;
};

export const READY_TIMEOUT_MS = 180_000;
