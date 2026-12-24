import { hostname as machineName } from 'node:os';

import { getLogger } from '@logtape/logtape';
import type { FrameAuthorities } from '@visor/frame-shared/wire/authorities';
import { instanceColor } from '@visor/shared/link/instances';
import { RequestError } from '@visor/shared/responses';
import { plainFingerprint } from '@visor/shared/sharing/certificates';
import {
  isLocalHostname,
  localLabel,
  networkHostname,
  shortNameOf,
} from '@visor/shared/sharing/network-names';
import { isOwnAddress, nearbyKey } from '@visor/shared/sharing/sharing';
import type { Nearby, SharingAuthority, SharingView } from '@visor/shared/sharing/sharing';
import { renderSVG } from 'uqr';

import type { SecretRow } from '~/server/database/secret-rows';
import { createSerial } from '~/server/runtime/serialize';

import { ADVERT_VERSION, createAdvertiser } from './advertise';
import { certificateFingerprint, keyFingerprint } from './authority';
import { createBootstrap } from './bootstrap';
import { browseVisors } from './browse';
import type { Linkable } from './browse';
import { createCertificates, publicAuthority } from './certificates';
import { createGroupCertificates } from './group';
import type { GroupAuthority } from './group';
import { runSecurity, trustOnMac, untrustOnMac } from './keychain';
import type { Security } from './keychain';
import { createListener } from './listener';
import type { ListenerOptions } from './listener';
import { mdnsFor, systemTools } from './mdns';
import type { MdnsTools } from './mdns';
import { createNameCheck, defaultShortName } from './names';
import { createPrefs } from './prefs';
import type { Prefs } from './prefs';
import type { SharingOptions } from './sharing-schemas';

const logger = getLogger(['visor', 'sharing', 'service']);

type Own = { name?: string; color?: string; icon?: string };

export type SharingServiceOptions = ListenerOptions & {
  row: SecretRow;
  certificates: SecretRow;
  own: () => Promise<Own>;
  linked: () => boolean;
  members: () => string[];
  linkedAddress: () => string | undefined;
  groupAuthority: () => GroupAuthority | undefined;
  memberHost: (url: string) => string | undefined;
  tools?: MdnsTools;
  security?: Security;
  spawn?: Parameters<typeof createAdvertiser>[1];
  ask: (holder: string, body: unknown) => Promise<unknown>;
  tellGroup: () => Promise<unknown>;
  listenBootstrap?: Parameters<typeof createBootstrap>[0]['listen'];
};

const WATCH_MS = 30_000;
const NEARBY_MS = 5000;

const warn = (what: string) => (error: unknown) => {
  logger.warning('{what} failed: {error}', { what, error });
};

const refuse = (message: string) => new RequestError('invalid-request', message);

const createParts = (options: SharingServiceOptions) => {
  const tools = options.tools ?? systemTools();
  const mdns = mdnsFor(tools);
  const listener = createListener(options);
  const prefs = createPrefs(options.row);
  const now = Date.now;
  const certificates = createCertificates(options.certificates, { restart: listener.restart, now });

  const serial = createSerial();

  const shortName = async (saved: Prefs) =>
    saved.name ?? defaultShortName((await options.own()).name);

  let renaming: string | undefined;
  let told: string | undefined;

  return {
    platform: tools.platform,
    available: Boolean(options.control),
    mdns,
    own: options.own,
    advertiser: createAdvertiser(mdns, options.spawn),
    bootstrap: createBootstrap({
      listen: options.listenBootstrap,
      now,
      onSetUp: () => {
        void serial(async () => {
          const saved = await prefs.read();

          await prefs.save({ phones: saved.phones + 1 });
        }).catch(warn('Counting a set-up phone'));
      },
    }),
    label: async () => `Visor on ${(await options.own()).name || machineName()}`,
    listener,
    prefs,
    shortName,
    serial,
    certificates,
    group: createGroupCertificates({
      certificates,
      listener,
      ask: options.ask,
      authority: options.groupAuthority,
      self: options.linkedAddress,
      memberHost: options.memberHost,
      confirmed: async () => (await prefs.read()).confirmedAuthority,
      now,
      announce: async (hostname) => {
        renaming = hostname;
        await options.tellGroup();
      },
    }),
    tellGroup: (certificate: string | undefined) => {
      const facts = JSON.stringify([listener.current()?.hostname, certificate]);

      if (facts === told) return;

      told = facts;
      options.tellGroup().catch(warn('Telling the group how this instance shares'));
    },
    keepingName: async (rename: () => Promise<void>) => {
      try {
        await rename();
      } finally {
        const announced = renaming;

        renaming = undefined;

        if (announced && announced !== listener.current()?.hostname) {
          options.tellGroup().catch(warn('Telling the group the name stays'));
        }
      }
    },
    hostname: () => renaming ?? listener.current()?.hostname,
    linked: options.linked,
    members: options.members,
    linkedAddress: options.linkedAddress,
    groupAuthority: options.groupAuthority,
    checkName: createNameCheck(mdns, () => listener.current()?.address),
    start: async (saved: Prefs, at?: string) =>
      listener.share(await listener.optionsFor(networkHostname(await shortName(saved)), at)),
  };
};

type Parts = ReturnType<typeof createParts>;

const reachedAt = <Url extends string | undefined>(
  parts: Parts,
  saved: Prefs,
  url: Url,
): string | Url => saved.ownAddress ?? parts.linkedAddress() ?? url;

const trustedOriginsOf = async (parts: Parts): Promise<string[]> => {
  const saved = await parts.prefs.read();
  const candidates = [saved.ownAddress, parts.linkedAddress(), parts.listener.status().url];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    if (!candidate) continue;

    try {
      seen.add(new URL(candidate).origin);
    } catch {
      // Malformed persisted addresses are ignored; writes are validated before saving.
    }
  }

  return [...seen];
};

const trustedAuthority = async (parts: Parts) => {
  const issuing = (await parts.group.issuing())?.certificate;

  return issuing ? publicAuthority(issuing) : parts.certificates.existing();
};

const viewOf = async (parts: Parts): Promise<SharingView> => {
  const saved = await parts.prefs.read();
  const status = parts.listener.status();
  const name = await parts.shortName(saved);
  const problem = parts.listener.problem();
  const url = reachedAt(parts, saved, status.url);

  const [own, authority, change] = await Promise.all([
    parts.listener.ownFiles(),
    trustedAuthority(parts),
    parts.group.awaitingOwner(),
  ]);

  const macTrust =
    parts.platform !== 'darwin' || own
      ? 'unavailable'
      : authority && saved.macTrusted === authority.fingerprint
        ? 'trusted'
        : 'untrusted';

  return {
    available: parts.available,
    enabled: status.state !== 'off' && status.state !== 'closed',
    state: status.state,
    ...(url ? { url } : {}),
    name,
    hostname: status.url ? new URL(status.url).hostname : networkHostname(name),
    ...(saved.ownAddress ? { ownAddress: saved.ownAddress } : {}),
    usualHost: new URL(parts.linkedAddress() ?? status.url ?? `https://${networkHostname(name)}`)
      .hostname,
    ...(saved.ownAddress && saved.ownAddress === parts.linkedAddress()
      ? { addressFromGroup: true as const }
      : {}),
    ...(nameLock(parts) ? { nameLocked: nameLock(parts) } : {}),
    certificate: own ? 'own' : 'visor',
    phones: saved.phones,
    publishing: parts.mdns.publishing(),
    macTrust,
    ...(problem ? { problem } : {}),
    ...(authority && !own ? { authority: plainFingerprint(authority.fingerprint) } : {}),
    ...(change
      ? {
          authorityChange: {
            holder: change.holder,
            fingerprint: plainFingerprint(change.fingerprint),
            previous: plainFingerprint(change.previous),
          },
        }
      : {}),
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

  if (launch && saved.enabled !== true && (saved.enabled === false || !files)) {
    return parts.listener.status();
  }

  if (files) {
    const shared = await parts.listener.share({
      ...requested,
      address: requested.address ?? (await parts.listener.address()),
    });

    // Remembered, so sharing stays on with Visor's own certificate once the files are moved away.
    if (!launch || saved.enabled === undefined) await parts.prefs.save({ enabled: true });

    return shared;
  }

  const short = requested.hostname && shortNameOf(requested.hostname);

  const next = await parts.prefs.save({ enabled: true, ...(short ? { name: short } : {}) });

  return parts.start(next, requested.address);
};

const advertFor = async (parts: Parts, saved: Prefs) => {
  const { state, url } = parts.listener.status();
  const current = parts.listener.current();

  if (state !== 'advertising' || !url || !current) return undefined;

  const own = await parts.own();
  const { hostname, port } = new URL(url);

  const authority = (await parts.listener.ownFiles()) ? undefined : await trustedAuthority(parts);

  const name = own.name || localLabel(hostname);
  const reached = reachedAt(parts, saved, url);

  return {
    id: saved.id,
    name,
    hostname,
    address: current.address,
    port: Number(port || 443),
    txt: {
      v: ADVERT_VERSION,
      url: reached,
      // Behind the owner's own address, linking with a code still reaches it by its network name.
      ...(reached === url ? {} : { local: url }),
      ...(own.name ? { name: own.name } : {}),
      color: instanceColor({ name, color: own.color }),
      ...(own.icon ? { icon: own.icon } : {}),
      ...(authority ? { ca: plainFingerprint(authority.fingerprint) } : {}),
    },
  };
};

const phoneMaterial = async (
  parts: Parts,
  advert: NonNullable<Awaited<ReturnType<typeof advertFor>>>,
) => {
  const issuing = await parts.group.issuing();

  if (!issuing) return undefined;

  return {
    name: advert.name,
    label: await parts.label(),
    url: advert.txt.url,
    hostname: advert.hostname,
    address: advert.address,
    authority: publicAuthority(issuing.certificate),
  };
};

const keepGroupCertificate = async (parts: Parts) => {
  const held = await parts.certificates.held();

  if (held && (!parts.linked() || parts.groupAuthority()?.holder === parts.linkedAddress())) {
    await parts.certificates.leave();

    return;
  }

  if (parts.linked()) await parts.group.keep();
};

/**
 * A group reaches this instance at the address it joined by. One that isn't its network name, like
 * a reverse proxy's, is the owner's own, so it's saved as that: leaving the group, or a group that
 * ends, then never sends phones, Nearby and sign-in back to the `.local` name.
 */
const keepLinkedAddress = async (parts: Parts) => {
  const saved = await parts.prefs.read();
  const linked = parts.linkedAddress();

  if (
    saved.ownAddress ||
    !linked ||
    !isOwnAddress(linked) ||
    isLocalHostname(new URL(linked).hostname)
  ) {
    return saved;
  }

  return parts.prefs.save({ ownAddress: linked });
};

const keepSharing = async (parts: Parts, saved: Prefs, current: SharingOptions) => {
  const address = await parts.listener.address().catch(() => undefined);

  if (address && address !== current.address) {
    logger.info('The LAN address changed; sharing again there.');
    await parts.start(saved, address).catch(warn('Sharing at the new address'));
  } else if (parts.listener.status().state === 'failed') {
    logger.info('LAN sharing stopped; sharing again.');
    await parts.start(saved, current.address).catch(warn('Sharing again'));
  }
};

const sync = async (parts: Parts) => {
  const saved = await keepLinkedAddress(parts);
  const current = parts.listener.current();

  if (saved.enabled === true && current) await keepSharing(parts, saved, current);

  const advert = await advertFor(parts, saved);

  parts.advertiser.update(advert);
  parts.bootstrap.update(advert ? await phoneMaterial(parts, advert) : undefined);
  await keepGroupCertificate(parts);
  parts.tellGroup((await parts.group.issuing())?.certificate);
};

const createNearby = (parts: Parts, members: () => string[]) => {
  let found: Promise<Linkable[]> | undefined;

  const browse = () => {
    found ??= parts.prefs
      .read()
      .then((saved) => browseVisors(parts.mdns, saved.id))
      .finally(() => setTimeout(() => (found = undefined), NEARBY_MS).unref?.());

    return found;
  };

  return {
    nearby: async (): Promise<Nearby[]> => {
      const linked = new Set(members());

      // A member the group knows by its network name may advertise its owner's own address.
      return (await browse()).map((item) => ({
        ...item,
        linked: linked.has(item.url) || linked.has(item.local ?? ''),
      }));
    },
    found: async (row: Pick<Linkable, 'id' | 'ca' | 'url' | 'local'>) =>
      (await browse()).find((item) => nearbyKey(item) === nearbyKey(row)),
  };
};

const removeFromKeychain = async (certificates: string[], security: Security) => {
  const left: string[] = [];

  for (const certificate of certificates) {
    if (await untrustOnMac(publicAuthority(certificate).der, security)) continue;

    logger.warning("One of Visor's certificate authorities couldn't be taken out of the keychain.");
    left.push(certificate);
  }

  return left;
};

const createMacTrust = (parts: Parts, security: Security) => ({
  trust: async () => {
    if (parts.platform !== 'darwin') {
      throw refuse('Only a Mac can add Visor to its keychain from here.');
    }

    const authority =
      (await trustedAuthority(parts)) ?? (await parts.certificates.authority(await parts.label()));

    if (!(await trustOnMac(authority.der, security))) {
      throw refuse("macOS didn't add Visor's certificates. Try again, and allow it when asked.");
    }

    const saved = await parts.prefs.read();
    const stale = saved.macAuthorities.filter((kept) => kept !== authority.certificate);
    const left = await removeFromKeychain(stale, security);

    await parts.prefs.save({
      macTrusted: authority.fingerprint,
      macAuthorities: [...left, authority.certificate],
    });
  },
  untrust: async (saved: Prefs) => {
    const held = await parts.certificates.held();

    // One trusted before each was remembered is found by the fingerprint that was.
    const known = [(await parts.certificates.existing())?.certificate, held?.authority].flatMap(
      (certificate) =>
        certificate && certificateFingerprint(certificate) === saved.macTrusted
          ? [certificate]
          : [],
    );

    const left = await removeFromKeychain(
      [...new Set([...saved.macAuthorities, ...known])],
      security,
    );

    await parts.prefs.save({ macTrusted: undefined, macAuthorities: left });
  },
});

const syncAfter = async <T>(parts: Parts, work: Promise<T>) => {
  const result = await work;

  await sync(parts).catch(warn('Checking what is advertised'));

  return result;
};

const nameLock = (parts: Parts) => {
  const self = parts.linkedAddress();
  const host = self && URL.canParse(self) ? new URL(self).hostname : undefined;
  const others = parts.members().some((url) => url !== self);

  return host && isLocalHostname(host) && others
    ? `The linked group knows this instance as ${host}, so the name stays while it's linked.`
    : undefined;
};

const createSettings = (options: SharingServiceOptions, parts: Parts) => {
  const { prefs, serial, listener } = parts;
  const view = () => viewOf(parts);
  const mac = createMacTrust(parts, options.security ?? runSecurity);

  return {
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
    trustOnThisMac: () => serial(() => mac.trust().then(view)),
    confirmAuthority: (fingerprint: string) =>
      serial(async () => {
        const change = await parts.group.awaitingOwner();

        if (!change || plainFingerprint(change.fingerprint) !== fingerprint) {
          throw refuse("That isn't the authority waiting to be confirmed. Look again.");
        }

        await prefs.save({ confirmedAuthority: change.fingerprint });
        await sync(parts).catch(warn('Checking what is advertised'));

        return view();
      }),
    setName: (short: string) =>
      serial(async () => {
        const locked = nameLock(parts);
        const hostname = networkHostname(short);

        if (locked) throw refuse(locked);

        if (!(await parts.checkName(short)).available) {
          throw refuse(`${hostname} is taken by another device.`);
        }

        await parts.keepingName(async () => {
          if (listener.current()) await parts.group.rename(hostname);

          const saved = await prefs.save({ name: short });

          if (listener.current()) await syncAfter(parts, parts.start(saved));
        });

        return view();
      }),
    setOwnAddress: (address: string | null) =>
      serial(async () => {
        const linked = parts.linkedAddress();

        if (address === null && linked && (await prefs.read()).ownAddress === linked) {
          throw refuse(
            `Linked instances reach this one at ${linked}, so it stays while it's linked.`,
          );
        }

        await prefs.save({ ownAddress: address ?? undefined });
        await sync(parts).catch(warn('Checking what is advertised'));

        return view();
      }),
  };
};

const describeSharing = async (parts: Parts) => {
  const view = await viewOf(parts);

  if (!view.enabled) return 'off';

  const certificate =
    view.certificate === 'own'
      ? "the owner's own certificate files"
      : (await parts.group.issuing())?.holder
        ? "the group's certificate"
        : "this instance's own Visor certificate";

  return `${view.state} as ${view.hostname}${view.url ? ` at ${view.url}` : ''}, with ${certificate}`;
};

const createIssuing = (parts: Parts) => ({
  issuingAuthority: async () => (await parts.group.issuing())?.certificate,
  holdAuthority: async () => (await parts.certificates.authority(await parts.label())).certificate,
  /**
   * What a wall frame trusts beside the certificate it pinned. The authorities, the one behind
   * Visor's certificate first: the group's while linked, which the holder makes even while the
   * owner's own certificate files serve, and this instance's own, made now if there's none yet.
   * And the key every certificate Visor serves this origin with is for, made now too, so a frame
   * paired to the owner's files keeps working once Visor issues the certificate.
   */
  frameAuthorities: async (): Promise<FrameAuthorities> => {
    const own = await parts.certificates.authority(await parts.label());

    const group =
      parts.groupAuthority()?.certificate ?? (await parts.certificates.held())?.authority;

    return {
      authorities:
        group && group !== own.certificate ? [group, own.certificate] : [own.certificate],
      keys: [keyFingerprint(await parts.certificates.serverKey())],
    };
  },
  signForMember: parts.group.sign,
  adoptGroup: (holder: string) => parts.serial(() => parts.group.adopt(holder)),
  serverCertificate: async (hostname: string) => {
    const leaf = await parts.certificates.server(hostname, await parts.label());

    return { cert: leaf.certificate, key: leaf.privateKey };
  },
  addPhone: async () => {
    const issued = parts.bootstrap.issue();

    if (!issued) throw refuse("Turn on Share on this network with Visor's own certificates first.");

    return { ...issued, svg: renderSVG(issued.url, { border: 2 }) };
  },
});

export const createSharingService = (options: SharingServiceOptions) => {
  const parts = createParts(options);
  const { prefs, serial, listener } = parts;
  let watch: ReturnType<typeof setInterval> | undefined;

  return {
    available: parts.available,
    view: () => viewOf(parts),
    trustedOrigins: () => trustedOriginsOf(parts),
    authority: async (): Promise<SharingAuthority> => {
      const held = await trustedAuthority(parts);

      return {
        authority: held
          ? {
              der: Buffer.from(held.der).toString('base64'),
              sha256: plainFingerprint(held.fingerprint),
            }
          : null,
      };
    },
    describe: () => describeSharing(parts),
    hostname: parts.hostname,
    checkName: parts.checkName,
    ...createNearby(parts, options.members),
    ...createSettings(options, parts),
    fromControl: (requested: Partial<SharingOptions>, launch: boolean) =>
      serial(() => syncAfter(parts, fromControl(parts, requested, launch))),
    resume: () =>
      serial(async () => {
        const saved = await prefs.read();

        if (saved.enabled === true && !listener.current()) {
          await parts.start(saved).catch(warn('Sharing again at start'));
        }

        await sync(parts).catch(warn('Checking what is advertised'));
        watch ??= setInterval(
          () => void serial(() => sync(parts)).catch(warn('Checking what is advertised')),
          WATCH_MS,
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
