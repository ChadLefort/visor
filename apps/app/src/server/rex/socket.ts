import { mkdtemp, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Where this machine's Rex server listens: the Unix socket `REX_SERVER` names, or Rex's own place
 * for it, in Application Support on a Mac and the user's runtime folder on Linux. A server at a
 * network address isn't this machine's, so it has none.
 */
export const rexSocket = (
  environment: Record<string, string | undefined>,
  home: string,
  platform: NodeJS.Platform = process.platform,
  uid = process.getuid?.(),
) => {
  const named = environment.REX_SERVER;

  if (named)
    return named.startsWith('unix://') ? decodeURIComponent(new URL(named).pathname) : undefined;

  if (platform === 'darwin') return join(home, 'Library/Application Support/rex/server.sock');

  // A service Visor runs under systemd may not inherit XDG_RUNTIME_DIR; the folder is still the uid's.
  const runtime =
    environment.XDG_RUNTIME_DIR ?? (uid === undefined ? undefined : `/run/user/${uid}`);

  return runtime ? join(runtime, 'rex/server.sock') : undefined;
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
