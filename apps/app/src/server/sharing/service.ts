import { hostname as machineName } from 'node:os';

import { WorkflowControlError } from '@visor/shared/responses';
import { networkHostname, type SharingView, SHORT_NAME } from '@visor/shared/sharing';

import type { SecretRow } from '@/server/database/secret-rows';
import type { SharingOptions } from '@/server/local-backend/sharing/sharing-runtime';

import { createCertificates } from './certificates';
import { createListener, type ListenerOptions } from './listener';
import { type MdnsTools, publishing, systemTools } from './mdns';
import { createNameCheck, defaultShortName } from './names';
import { createPrefs, createSerial, type Prefs } from './prefs';

export type SharingServiceOptions = ListenerOptions & {
  row: SecretRow;
  certificates: SecretRow;
  instanceName: () => Promise<string | undefined>;
  /** Whether this instance is linked, which pins its network name and address. */
  linked: () => boolean;
  tools?: MdnsTools;
  now?: () => number;
};

const refuse = (message: string) => new WorkflowControlError('invalid-request', message);

/** The service's parts, for the actions beside it. */
const createParts = (options: SharingServiceOptions) => {
  const tools = options.tools ?? systemTools();
  const listener = createListener(options);
  const prefs = createPrefs(options.row);

  const shortName = async (saved: Prefs) =>
    saved.name ?? defaultShortName(await options.instanceName());

  return {
    tools,
    listener,
    prefs,
    shortName,
    serial: createSerial(),
    certificates: createCertificates(options.certificates, options.now),
    checkName: createNameCheck(tools, () => listener.current()?.address),
    start: async (saved: Prefs, at?: string) =>
      listener.share(await listener.optionsFor(networkHostname(await shortName(saved)), at)),
  };
};

type Parts = ReturnType<typeof createParts>;

const viewOf = async (options: SharingServiceOptions, parts: Parts): Promise<SharingView> => {
  const saved = await parts.prefs.read();
  const status = parts.listener.status();
  const name = await parts.shortName(saved);
  const problem = parts.listener.problem();
  const url = saved.ownAddress ?? status.url;

  return {
    available: Boolean(options.control),
    enabled: status.state !== 'off' && status.state !== 'closed',
    state: status.state,
    ...(url ? { url } : {}),
    name,
    hostname: status.url ? new URL(status.url).hostname : networkHostname(name),
    ...(saved.ownAddress ? { ownAddress: saved.ownAddress } : {}),
    certificate: (await parts.listener.ownFiles()) ? 'own' : 'visor',
    phones: saved.phones,
    publishing: publishing(parts.tools),
    macTrust: 'unavailable',
    ...(problem ? { problem } : {}),
  };
};

/**
 * Sharing asked for by the desktop app at launch or by `backend share`. The owner's own
 * certificate files share as they always have, unless the owner turned sharing off; without them,
 * a launch leaves it to `resume` and a share command turns Visor's own sharing on.
 */
const fromControl = async (parts: Parts, requested: Partial<SharingOptions>, launch: boolean) => {
  const saved = await parts.prefs.read();
  const files = Boolean(requested.certificateFile && requested.privateKeyFile);

  if (launch && saved.enabled !== true && (saved.enabled === false || !files))
    return parts.listener.status();

  if (files) {
    const shared = await parts.listener.share({
      ...requested,
      address: requested.address ?? (await parts.listener.address()),
    });

    if (!launch) await parts.prefs.save({ enabled: true });

    return shared;
  }

  // `backend share --hostname visor-cake.local`, as a service's unit runs it, names it.
  const short = /^visor-(.+)\.local$/.exec(requested.hostname ?? '')?.[1];

  const next = await parts.prefs.save({
    enabled: true,
    ...(short && SHORT_NAME.test(short) ? { name: short } : {}),
  });

  return parts.start(next, requested.address);
};

/**
 * Sharing on the home network as the owner chooses it in Settings: on or off, under which
 * `visor-<name>.local`, and with which certificate. Visor's own authority issues the certificate
 * unless the owner put their own in the profile, which wins.
 */
export const createSharingService = (options: SharingServiceOptions) => {
  const parts = createParts(options);
  const { prefs, serial, listener } = parts;
  const view = () => viewOf(options, parts);

  return {
    view,
    checkName: parts.checkName,
    /** Turns sharing on, as Settings' switch does, or off. */
    setEnabled: (enabled: boolean) =>
      serial(async () => {
        const saved = await prefs.save({ enabled });

        if (enabled) await parts.start(saved);
        else await listener.unshare();

        return view();
      }),
    /** Changes the network name, once it's free, and shares under it if sharing is on. */
    setName: (short: string) =>
      serial(async () => {
        if (options.linked())
          throw refuse('Leave the linked group before changing the network name.');

        if (!(await parts.checkName(short)).available)
          throw refuse(`visor-${short}.local is taken by another device.`);

        const saved = await prefs.save({ name: short });

        if (listener.current()) await parts.start(saved);

        return view();
      }),
    /** Sends phones and other Visors to the owner's own address, like a reverse proxy's, or back. */
    setOwnAddress: (address: string | null) =>
      serial(async () => {
        if (options.linked())
          throw refuse("Leave the linked group before changing this instance's address.");

        await prefs.save({ ownAddress: address ?? undefined });

        return view();
      }),
    fromControl: (requested: Partial<SharingOptions>, launch: boolean) =>
      serial(() => fromControl(parts, requested, launch)),
    /** Shares again after a restart when the owner left it on. */
    resume: () =>
      serial(async () => {
        const saved = await prefs.read();

        if (saved.enabled === true && !listener.current())
          await parts.start(saved).catch(() => undefined);
      }),
    /** The certificate this server shares with, issued by Visor's own authority. */
    serverCertificate: async (hostname: string) => {
      const label = `Visor on ${(await options.instanceName()) || machineName()}`;
      const leaf = await parts.certificates.server(hostname, label);

      return { cert: leaf.certificate, key: leaf.privateKey };
    },
  };
};

export type SharingService = ReturnType<typeof createSharingService>;
