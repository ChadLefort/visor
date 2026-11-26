import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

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

// Bun's ws+unix:// URL parser rejects spaces (e.g. macOS Application Support), so symlink from tmpdir.
export const reachableSocket = async (socket: string) => {
  if (!/\s/.test(socket)) return socket;

  const link = join(await mkdtemp(join(tmpdir(), 'visor-rex-')), 'rex.sock');

  await symlink(socket, link);

  return link;
};

export const removeReachableSocket = async (socket: string, reachable: string) => {
  if (reachable !== socket) await rm(dirname(reachable), { recursive: true, force: true });
};
