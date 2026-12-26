import { dlopen, FFIType } from 'bun:ffi';
import { Database } from 'bun:sqlite';
import { open } from 'node:fs/promises';
import { connect } from 'node:net';
import { join } from 'node:path';

import type { PermissionCheck } from '@visor/shared/setup/setup';
import { isPrivateIPv4 } from '@visor/shared/sites/sites';

import { homeDirectory } from '~/server/runtime/home';
import { readMacDefaultRoute } from '~/server/sharing/lan-address';
import type { MacDefaultRoute } from '~/server/sharing/lan-address';

const TCC = 'Library/Application Support/com.apple.TCC/TCC.db';

// Only a process with Full Disk Access can open macOS's own permission database. Opening it reads
// nothing.
const hasFullDisk = async (home: string) => {
  try {
    await (await open(join(home, TCC), 'r')).close();

    return true;
  } catch {
    // An unreadable privacy database means Full Disk Access is not confirmed.

    return false;
  }
};

const readApproval = (path: string) => {
  const database = new Database(path, { readonly: true });

  try {
    const rows = database
      .query<{ auth_value: number }, []>(
        "SELECT auth_value FROM access WHERE service = 'kTCCServiceSystemPolicyAppBundles' AND client LIKE 'dev.visor.%'",
      )
      .all();

    return rows.length ? rows.some((row) => row.auth_value === 2) : undefined;
  } finally {
    database.close();
  }
};

// macOS has no way to ask whether App Management is on, but with Full Disk Access Visor can read its
// own row in the permission database. Without one, Visor can't tell, which doesn't mean it's off.
const hasAppManagement = (files: string[]) => {
  let answered: boolean | undefined;

  for (const file of files) {
    try {
      answered = readApproval(file) ?? answered;
    } catch {
      // Unreadable without Full Disk Access.
    }
  }

  return answered;
};

const localGateway = async () => {
  const { gateway, interface: iface } = await readMacDefaultRoute().catch(
    (): MacDefaultRoute => ({}),
  );

  // A VPN's route isn't the local network, so it answers nothing about this permission.
  return gateway && isPrivateIPv4(gateway) && iface && /^en\d/.test(iface) ? gateway : undefined;
};

const NOT_ALLOWED = new Set(['EHOSTUNREACH', 'EPERM', 'EACCES']);

// Knocks on the router: any answer, a refusal included, means macOS let the connection out. With
// the permission off macOS fails it at once. The first check is what makes macOS ask, if it hasn't.
const reachesLocalNetwork = async () => {
  const gateway = await localGateway().catch(
    () => /* Without a gateway the local-network permission check is inconclusive. */ undefined,
  );

  if (!gateway) return undefined;

  return new Promise<boolean | undefined>((resolve) => {
    const socket = connect({ host: gateway, port: 53, timeout: 1500 });

    const finish = (granted?: boolean) => {
      socket.destroy();
      resolve(granted);
    };

    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish());
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED') finish(true);
      else finish(NOT_ALLOWED.has(error.code ?? '') ? false : undefined);
    });
  });
};

// oxlint-disable-next-line visor/comments -- how macOS answers a process without a run loop
// Ask in the backend that launches agent-desktop, without prompting or reading another app.
// AXIsProcessTrusted puts Visor among the apps System Settings offers under its + button, but keeps
// its first answer for as long as a process without a run loop lives, so it misses a grant made while
// Visor runs. CGPreflightPostEventAccess answers the same switch live.
const hasAccessibility = () => {
  try {
    const library = dlopen(
      '/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices',
      {
        AXIsProcessTrusted: { args: [], returns: FFIType.bool },
        CGPreflightPostEventAccess: { args: [], returns: FFIType.bool },
      },
    );

    try {
      library.symbols.AXIsProcessTrusted();

      return library.symbols.CGPreflightPostEventAccess();
    } finally {
      library.close();
    }
  } catch {
    // An unavailable platform accessibility API leaves permission unknown.

    return undefined;
  }
};

type PermissionProbes = {
  accessibility?: () => boolean | undefined;
  platform?: NodeJS.Platform;
  home?: string;
  systemDatabase?: string;
  localNetwork?: () => Promise<boolean | undefined>;
};

export const checkPermissions = async ({
  accessibility = hasAccessibility,
  platform = process.platform,
  home = homeDirectory(),
  systemDatabase = join('/', TCC),
  localNetwork = reachesLocalNetwork,
}: PermissionProbes = {}): Promise<PermissionCheck[]> =>
  platform === 'darwin'
    ? [
        {
          permission: 'app-management',
          granted: hasAppManagement([join(home, TCC), systemDatabase]),
        },
        { permission: 'local-network', granted: await localNetwork() },
        // Failing to open a protected file can't tell a switch that's off from one macOS no longer
        // matches to this build, so only success is an answer.
        { permission: 'full-disk', ...((await hasFullDisk(home)) && { granted: true }) },
        { permission: 'accessibility', granted: accessibility() },
      ]
    : [];
