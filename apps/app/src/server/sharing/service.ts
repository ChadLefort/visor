import { hostname as machineName } from 'node:os';

import { getLogger } from '@logtape/logtape';
import { WorkflowControlError } from '@visor/shared/responses';
import { type Nearby, networkHostname, type SharingView, SHORT_NAME } from '@visor/shared/sharing';
import { renderSVG } from 'uqr';

import type { SecretRow } from '@/server/database/secret-rows';
import type { SharingOptions } from '@/server/local-backend/sharing/sharing-runtime';

import { ADVERT_VERSION, createAdvertiser } from './advertise';
import { createBootstrap } from './bootstrap';
import { browseVisors, type Found } from './browse';
import { createCertificates, publicAuthority } from './certificates';
import { createGroupCertificates } from './group';
import { runSecurity, type Security, trustOnMac, untrustOnMac } from './keychain';
import { createListener, type ListenerOptions } from './listener';
import { type MdnsTools, publishing, systemTools } from './mdns';
import { createNameCheck, defaultShortName } from './names';
import { createPrefs, createSerial, type Prefs } from './prefs';

const logger = getLogger(['visor', 'sharing', 'service']);

/** This instance as it names itself in Settings. */
type Own = { name?: string; color?: string; icon?: string };

export type SharingServiceOptions = ListenerOptions & {
  row: SecretRow;
  certificates: SecretRow;
  own: () => Promise<Own>;
  /** Whether this instance is linked, which pins its network name and address. */
  linked: () => boolean;
  /** The linked group's addresses, which Nearby marks as linked. */
  members: () => string[];
  /** The address the linked group knows this instance by, which it advertises so others match it. */
  linkedAddress: () => string | undefined;
  tools?: MdnsTools;
  security?: Security;
  /** Starts a long-running mDNS publisher; tests pass a fake. */
  spawn?: Parameters<typeof createAdvertiser>[1];
  /** Calls the instance holding the linked group's authority, signed with this one's link key. */
  ask?: (holder: string, body: unknown) => Promise<unknown>;
  /** Starts the phone setup server; tests pass a fake. */
  listenBootstrap?: Parameters<typeof createBootstrap>[0]['listen'];
  /** How often to check the LAN address and what's advertised. */
  watchMs?: number;
  now?: () => number;
};

const WATCH_MS = 30_000;
const NEARBY_MS = 5000;

const plainFingerprint = (fingerprint: string) => fingerprint.replaceAll(':', '').toLowerCase();

const refuse = (message: string) => new WorkflowControlError('invalid-request', message);

/** The service's parts, for the actions beside it. */
const createParts = (options: SharingServiceOptions) => {
  const tools = options.tools ?? systemTools();
  const listener = createListener(options);
  const prefs = createPrefs(options.row);
  const certificates = createCertificates(options.certificates, options.now);

  const shortName = async (saved: Prefs) =>
    saved.name ?? defaultShortName((await options.own()).name);

  return {
    tools,
    own: options.own,
    advertiser: createAdvertiser(tools, options.spawn),
    bootstrap: createBootstrap({
      listen: options.listenBootstrap,
      now: options.now,
      onSetUp: () => {
        void prefs
          .read()
          .then((saved) => prefs.save({ phones: saved.phones + 1 }))
          .catch(() => undefined);
      },
    }),
    label: async () => `Visor on ${(await options.own()).name || machineName()}`,
    listener,
    prefs,
    shortName,
    serial: createSerial(),
    certificates,
    group: createGroupCertificates({ certificates, listener, ask: options.ask }),
    linked: options.linked,
    linkedAddress: options.linkedAddress,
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
  const own = await parts.listener.ownFiles();
  const authority = await parts.certificates.existing();

  const macTrust =
    parts.tools.platform !== 'darwin' || own
      ? 'unavailable'
      : authority && saved.macTrusted === authority.fingerprint
        ? 'trusted'
        : 'untrusted';

  return {
    available: Boolean(options.control),
    enabled: status.state !== 'off' && status.state !== 'closed',
    state: status.state,
    ...(url ? { url } : {}),
    name,
    hostname: status.url ? new URL(status.url).hostname : networkHostname(name),
    ...(saved.ownAddress ? { ownAddress: saved.ownAddress } : {}),
    certificate: own ? 'own' : 'visor',
    phones: saved.phones,
    publishing: publishing(parts.tools),
    macTrust,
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

// What this instance advertises while it shares: its name, badge, address and authority.
const advertFor = async (parts: Parts, saved: Prefs) => {
  const status = parts.listener.status();
  const current = parts.listener.current();

  if (status.state !== 'advertising' || !status.url || !current) return undefined;

  const own = await parts.own();
  const { hostname, port } = new URL(status.url);

  const authority = (await parts.listener.ownFiles())
    ? undefined
    : await parts.certificates.existing();

  return {
    id: saved.id,
    name: own.name || hostname.replace(/\.local$/, ''),
    hostname,
    address: current.address,
    port: Number(port || 443),
    txt: {
      v: ADVERT_VERSION,
      url: saved.ownAddress ?? parts.linkedAddress() ?? status.url,
      ...(own.name ? { name: own.name } : {}),
      ...(own.color ? { color: own.color } : {}),
      ...(own.icon ? { icon: own.icon } : {}),
      ...(authority ? { ca: plainFingerprint(authority.fingerprint) } : {}),
    },
  };
};

// What a phone gets: the authority behind this server's certificate, when it's Visor's.
const phoneMaterial = async (
  parts: Parts,
  advert: NonNullable<Awaited<ReturnType<typeof advertFor>>>,
) => {
  const issuing = await parts.group.issuing();

  if (!issuing) return undefined;

  return {
    name: (await parts.own()).name || advert.hostname,
    label: await parts.label(),
    url: advert.txt.url,
    hostname: advert.hostname,
    address: advert.address,
    authority: publicAuthority(issuing.certificate),
  };
};

// A linked instance renews the group's certificate before it ends; one that left goes back to its own.
const keepGroupCertificate = async (parts: Parts) => {
  const holder = (await parts.certificates.group())?.holder;

  if (!holder) return;

  if (!parts.linked()) {
    await parts.certificates.leave();
    await parts.listener.restart();
  } else if (await parts.group.due())
    await parts.group.adopt(holder).catch((error: unknown) => {
      logger.warning("The group's certificate could not be renewed: {error}", { error });
    });
};

/**
 * Keeps what's advertised in step with sharing, and shares again at the new address when the LAN
 * address changes, as it does when a laptop moves between networks.
 */
const sync = async (parts: Parts) => {
  const saved = await parts.prefs.read();
  const current = parts.listener.current();

  if (saved.enabled === true && current) {
    const address = await parts.listener.address().catch(() => undefined);

    if (address && address !== current.address) {
      logger.info('The LAN address changed; sharing again there.');
      await parts.start(saved, address).catch(() => undefined);
    }
  }

  const advert = await advertFor(parts, saved);

  parts.advertiser.update(advert);
  parts.bootstrap.update(advert ? await phoneMaterial(parts, advert) : undefined);
  await keepGroupCertificate(parts);
};

/** Other Visors sharing on this network, asked once for everyone looking in the next few seconds. */
const createNearby = (parts: Parts, members: () => string[]) => {
  let found: Promise<Found[]> | undefined;

  const browse = () => {
    found ??= parts.prefs
      .read()
      .then((saved) => browseVisors(parts.tools, saved.id))
      .finally(() => setTimeout(() => (found = undefined), NEARBY_MS).unref?.());

    return found;
  };

  return {
    nearby: async (): Promise<Nearby[]> => {
      const linked = new Set(members());

      return (await browse()).map(({ ca: _ca, ...item }) => ({
        ...item,
        linked: linked.has(item.url),
      }));
    },
    /** One of the Visors found nearby, by its id, for linking with it. */
    found: async (id: string) => (await browse()).find((item) => item.id === id),
  };
};

/** This Mac's login keychain, trusting Visor's authority as the owner allows. */
const createMacTrust = (parts: Parts, security: Security) => ({
  trust: async () => {
    if (parts.tools.platform !== 'darwin')
      throw refuse('Only a Mac can add Visor to its keychain from here.');

    const authority = await parts.certificates.authority(await parts.label());

    if (!(await trustOnMac(authority.der, security)))
      throw refuse("macOS didn't add Visor's certificates. Try again, and allow it when asked.");

    await parts.prefs.save({ macTrusted: authority.fingerprint });
  },
  // Turning sharing off takes Visor's authority back out of the keychain, as Settings says.
  untrust: async (saved: Prefs) => {
    const authority = await parts.certificates.existing();

    if (!saved.macTrusted || !authority) return;

    if (!(await untrustOnMac(authority.der, security)))
      logger.warning("Visor's certificate authority couldn't be taken out of the keychain.");

    await parts.prefs.save({ macTrusted: undefined });
  },
});

/** Does `work`, then checks the LAN address and what's advertised, as it may have changed them. */
const syncAfter = async <T>(parts: Parts, work: Promise<T>) => {
  const result = await work;

  await sync(parts).catch(() => undefined);

  return result;
};

/** What the owner changes in Settings: sharing on or off, the keychain, the name and the address. */
const createSettings = (options: SharingServiceOptions, parts: Parts) => {
  const { prefs, serial, listener } = parts;
  const view = () => viewOf(options, parts);
  const mac = createMacTrust(parts, options.security ?? runSecurity);

  return {
    /** Turns sharing on, as Settings' switch does, or off. */
    setEnabled: (enabled: boolean) =>
      serial(async () => {
        const saved = await prefs.save({ enabled });

        if (enabled) await syncAfter(parts, parts.start(saved));
        else {
          await syncAfter(parts, Promise.resolve(listener.unshare()));
          await mac.untrust(saved);
        }

        return view();
      }),
    /**
     * Asks macOS to trust Visor's authority in the owner's login keychain, so browsers on this Mac
     * open its address without a warning. macOS asks the owner first.
     */
    trustOnThisMac: () => serial(() => mac.trust().then(view)),
    /** Changes the network name, once it's free, and shares under it if sharing is on. */
    setName: (short: string) =>
      serial(async () => {
        if (options.linked())
          throw refuse('Leave the linked group before changing the network name.');

        if (!(await parts.checkName(short)).available)
          throw refuse(`visor-${short}.local is taken by another device.`);

        const saved = await prefs.save({ name: short });

        if (listener.current()) await syncAfter(parts, parts.start(saved));

        return view();
      }),
    /** Sends phones and other Visors to the owner's own address, like a reverse proxy's, or back. */
    setOwnAddress: (address: string | null) =>
      serial(async () => {
        if (options.linked())
          throw refuse("Leave the linked group before changing this instance's address.");

        await prefs.save({ ownAddress: address ?? undefined });
        await sync(parts).catch(() => undefined);

        return view();
      }),
  };
};

/** The certificates this instance shares with, and hands linked members and phones. */
const createIssuing = (parts: Parts) => ({
  /** The authority behind this server's certificate, for other instances to pin. */
  issuingAuthority: async () => (await parts.group.issuing())?.certificate,
  /** Who holds the authority behind this server's certificate, when it's not this instance. */
  issuingHolder: async () => (await parts.group.issuing())?.holder,
  /**
   * The authorities a wall frame trusts beside the certificate it pinned: the group's while
   * linked, and this instance's own, made now if there's none yet. Unlike `issuingAuthority`
   * they come while the owner's own certificate files serve, so a frame paired to those keeps
   * working once Visor issues the certificate.
   */
  frameAuthorities: async () => {
    const own = await parts.certificates.authority(await parts.label());
    const group = (await parts.certificates.group())?.authority;

    return group && group !== own.certificate ? [group, own.certificate] : [own.certificate];
  },
  /** Signs a linked member's certificate with this instance's authority. */
  signForMember: parts.group.sign,
  /** Takes a certificate from the group's authority, after linking. */
  adoptGroup: (holder: string) => parts.serial(() => parts.group.adopt(holder)),
  /** The certificate this server shares with, issued by Visor's own authority. */
  serverCertificate: async (hostname: string) => {
    const leaf = await parts.certificates.server(hostname, await parts.label());

    return { cert: leaf.certificate, key: leaf.privateKey };
  },
  /** A QR code and one-time address for a phone to set itself up with. */
  addPhone: async () => {
    const issued = parts.bootstrap.issue();

    if (!issued) throw refuse("Turn on Share on this network with Visor's own certificates first.");

    return { ...issued, svg: renderSVG(issued.url, { border: 2 }) };
  },
});

/**
 * Sharing on the home network as the owner chooses it in Settings: on or off, under which
 * `visor-<name>.local`, and with which certificate. Visor's own authority issues the certificate
 * unless the owner put their own in the profile, which wins.
 */
export const createSharingService = (options: SharingServiceOptions) => {
  const parts = createParts(options);
  const { prefs, serial, listener } = parts;
  let watch: ReturnType<typeof setInterval> | undefined;

  return {
    view: () => viewOf(options, parts),
    checkName: parts.checkName,
    ...createNearby(parts, options.members),
    ...createSettings(options, parts),
    fromControl: (requested: Partial<SharingOptions>, launch: boolean) =>
      serial(() => syncAfter(parts, fromControl(parts, requested, launch))),
    /** Shares again after a restart when the owner left it on, and keeps watching. */
    resume: () =>
      serial(async () => {
        const saved = await prefs.read();

        if (saved.enabled === true && !listener.current())
          await parts.start(saved).catch(() => undefined);

        await sync(parts).catch(() => undefined);
        watch ??= setInterval(
          () => void serial(() => sync(parts)).catch(() => undefined),
          options.watchMs ?? WATCH_MS,
        );
        watch.unref?.();
      }),
    ...createIssuing(parts),
    close: () => {
      clearInterval(watch);
      parts.advertiser.close();
      parts.bootstrap.close();
    },
  };
};

export type SharingService = ReturnType<typeof createSharingService>;
