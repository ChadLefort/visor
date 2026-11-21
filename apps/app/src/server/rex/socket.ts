import { mkdtemp, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Where this machine's Rex server listens: the Unix socket `REX_SERVER` names, or Rex's own place
 * for it on a Mac. A server at a network address isn't this machine's, so it has none.
 */
export const rexSocket = (environment: Record<string, string | undefined>, home: string) => {
  const named = environment.REX_SERVER;

  if (named)
    return named.startsWith('unix://') ? decodeURIComponent(new URL(named).pathname) : undefined;

  return process.platform === 'darwin'
    ? join(home, 'Library/Application Support/rex/server.sock')
    : undefined;
};

/**
 * A path to the socket Bun's `ws+unix://` can open. It reads the path from a URL, where a space
 * doesn't survive, and Rex's folder on a Mac has one; a link from a new folder in the temporary
 * folder, which only this user can read, doesn't.
 */
export const reachableSocket = async (socket: string) => {
  if (!/\s/.test(socket)) return socket;

  const link = join(await mkdtemp(join(tmpdir(), 'visor-rex-')), 'rex.sock');

  await symlink(socket, link);

  return link;
};
