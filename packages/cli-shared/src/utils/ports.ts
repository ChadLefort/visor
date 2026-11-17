import { createConnection, createServer } from 'node:net';

const bindable = (port: number, host: string) =>
  new Promise<boolean>((resolve) => {
    const server = createServer();

    // A host without IPv6 can't conflict on it.
    server.once('error', (error: NodeJS.ErrnoException) => resolve(error.code === 'EAFNOSUPPORT'));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });

/** Free on every address, so nothing else on 0.0.0.0 or :: would answer for it. */
export const isPortFree = async (port: number) => {
  for (const host of ['127.0.0.1', '0.0.0.0', '::1', '::'])
    if (!(await bindable(port, host))) return false;

  return true;
};

/** Whether something accepts connections on the port at 127.0.0.1. */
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

/** Whether the port starts listening within `timeoutMs`, asking twice a second. */
export const waitUntilListening = async (port: number, timeoutMs: number) => {
  for (const deadline = Date.now() + timeoutMs; !(await isListening(port)); await Bun.sleep(500))
    if (Date.now() > deadline) return false;

  return true;
};

/** How long a managed start waits for its servers to listen. */
export const READY_TIMEOUT_MS = 180_000;

/**
 * The same probe as a `node -e` script for inside a container, where Docker's host listener answers
 * before an app has started. It exits 0 once every port accepts, or 1 after `waitMs` (0 checks once).
 */
export const listeningScript = (ports: number[], waitMs = 0) =>
  `const net=require('net');const end=Date.now()+${waitMs};const check=()=>Promise.all(${JSON.stringify(ports)}.map(port=>new Promise((ok,no)=>{const s=net.connect(port,'127.0.0.1',()=>{s.destroy();ok()});s.setTimeout(1000,()=>{s.destroy();no()});s.on('error',no)}))).then(()=>process.exit(0),()=>Date.now()<end?setTimeout(check,500):process.exit(1));check()`;
