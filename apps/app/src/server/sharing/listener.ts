import { access } from 'node:fs/promises';

import { getLogger } from '@logtape/logtape';
import { WorkflowControlError } from '@visor/shared/responses';

import { certificateHostname } from '@/server/local-backend/cli';
import { discoverLanAddress } from '@/server/local-backend/sharing/lan-address';
import { sharingTlsFiles } from '@/server/local-backend/sharing/rules';
import type { SharingOptions, SharingStatus } from '@/server/local-backend/sharing/sharing-runtime';

const logger = getLogger(['visor', 'sharing', 'listener']);

/** The backend's LAN listener, which only a real backend has; development servers have none. */
export type SharingControl = {
  share: (options: SharingOptions) => Promise<SharingStatus>;
  unshare: () => Promise<SharingStatus>;
  status: () => SharingStatus;
  options: () => SharingOptions | undefined;
};

export type ListenerOptions = {
  control?: SharingControl;
  /** The profile folder, where the owner's own certificate files may be. */
  root: string;
  discoverAddress?: () => Promise<string>;
  exists?: (path: string) => Promise<boolean>;
};

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

/**
 * Starts and stops the LAN listener under a hostname, with the owner's own certificate files when
 * the profile has them and Visor's own certificate otherwise, and remembers why it last failed.
 */
export const createListener = (options: ListenerOptions) => {
  const tls = sharingTlsFiles(options.root);
  let problem: string | undefined;

  const ownFiles = async () =>
    (await (options.exists ?? exists)(tls.certificate)) &&
    (await (options.exists ?? exists)(tls.privateKey));

  const address = () => (options.discoverAddress ?? discoverLanAddress)();

  // The owner's own certificate names the host it was made for; Visor's names the network name.
  const wanted = async (hostname: string, at: string): Promise<SharingOptions> => {
    if (!(await ownFiles())) return { address: at, hostname };

    const named = await certificateHostname(tls.certificate);

    return {
      address: at,
      ...(named ? { hostname: named } : {}),
      certificateFile: tls.certificate,
      privateKeyFile: tls.privateKey,
    };
  };

  return {
    ownFiles,
    address,
    problem: () => problem,
    status: () => options.control?.status() ?? { state: 'off' as const },
    current: () => options.control?.options(),
    unshare: () => options.control?.unshare(),
    /** Shares as asked, replacing sharing that's on with other options. */
    share: async (requested: SharingOptions) => {
      const control = options.control;

      if (!control)
        throw new WorkflowControlError(
          'invalid-request',
          "Sharing needs the Visor backend. This server can't share.",
        );

      try {
        const current = control.options();

        if (current && !Bun.deepEquals(current, requested)) await control.unshare();

        const status = await control.share(requested);

        problem = undefined;

        return status;
      } catch (error) {
        problem = error instanceof Error ? error.message : 'Sharing could not start.';
        logger.warning('LAN sharing could not start: {problem}', { problem });

        throw new WorkflowControlError('unavailable', problem);
      }
    },
    /** Shares again as it is, to serve a certificate that changed. */
    restart: async () => {
      const current = options.control?.options();

      if (!current || !options.control) return;

      await options.control.unshare();
      await options.control.share(current);
    },
    /** What to share with under `hostname`, at this machine's LAN address unless given one. */
    optionsFor: async (hostname: string, at?: string) => wanted(hostname, at ?? (await address())),
  };
};
