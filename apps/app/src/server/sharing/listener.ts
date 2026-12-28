import { access } from 'node:fs/promises';

import { getLogger } from '@logtape/logtape';
import { RequestError } from '@visor/shared/responses';

import { discoverLanAddress } from './lan-address';
import { certificateHostname, sharingTlsFiles } from './rules';
import type { SharingOptions, SharingStatus } from './sharing-schemas';

const logger = getLogger(['visor', 'sharing', 'listener']);

export type SharingControl = {
  share: (options: SharingOptions) => Promise<SharingStatus>;
  unshare: () => Promise<SharingStatus>;
  status: () => SharingStatus;
  options: () => SharingOptions | undefined;
};

export type ListenerOptions = {
  control?: SharingControl;
  root: string;
  discoverAddress?: () => Promise<string>;
  exists?: (path: string) => Promise<boolean>;
};

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

export const createListener = (options: ListenerOptions) => {
  const tls = sharingTlsFiles(options.root);
  let problem: string | undefined;

  const ownFiles = async () =>
    (await (options.exists ?? exists)(tls.certificate)) &&
    (await (options.exists ?? exists)(tls.privateKey));

  const address = () => (options.discoverAddress ?? discoverLanAddress)();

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

  const status = (): SharingStatus => options.control?.status() ?? { state: 'off' };

  const starting = async (start: (control: SharingControl) => Promise<SharingStatus>) => {
    if (!options.control) {
      throw new RequestError(
        'invalid-request',
        "Sharing needs the Visor backend. This server can't share.",
      );
    }

    try {
      const started = await start(options.control);

      problem = undefined;

      return started;
    } catch (error) {
      problem = error instanceof Error ? error.message : 'Sharing could not start.';
      logger.warning('LAN sharing could not start: {problem}', { problem });

      throw new RequestError('unavailable', problem);
    }
  };

  const shareWith = async (control: SharingControl, requested: SharingOptions) => {
    const current = control.options();

    if (current && !Bun.deepEquals(current, requested)) await control.unshare();

    return control.share(requested);
  };

  return {
    ownFiles,
    address,
    problem: () => problem,
    status,
    current: () => options.control?.options(),
    unshare: async () => {
      await options.control?.unshare();
      problem = undefined;

      return status();
    },
    share: (requested: SharingOptions) => starting((control) => shareWith(control, requested)),
    shareAs: (hostname: string, at?: string) =>
      starting(async (control) =>
        shareWith(control, await wanted(hostname, at ?? (await address()))),
      ),
    restart: async () => {
      const current = options.control?.options();

      if (!current) return;

      await starting(async (control) => {
        await control.unshare();

        return control.share(current);
      });
    },
  };
};
