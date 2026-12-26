import { connect, createServer } from 'node:net';

const OPEN = 'open';

const listens = (address: string, onOpen: () => void) =>
  new Promise<boolean>((resolve) => {
    const server = createServer((socket) => {
      socket.on('error', () => {});
      socket.once('data', (message) => {
        if (message.toString() === OPEN) onOpen();

        socket.end();
      });
    });

    server.once('error', () => resolve(false));
    server.listen(address, () => resolve(true));
  });

const askToOpen = (address: string) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(address, () => socket.write(OPEN));

    socket.resume();
    socket.once('error', () => resolve(false));
    socket.once('close', () => resolve(true));
  });

export const isOnlyVisor = async (address: string, onOpen: () => void) => {
  if (await listens(address, onOpen)) return true;

  if (await askToOpen(address)) return false;

  return listens(address, onOpen);
};
