import { X509Certificate } from 'node:crypto';

import type { BackendStatus, LinkMember, LinkView } from '@visor/shared/link';
import type { Nearby } from '@visor/shared/sharing';

import { certificateError } from '@/server/link/tls-errors';

import type { InstancesReport, MemberCheck } from './check-report';

/** How long each probe of another instance waits; a check makes a few. */
const PROBE_MS = 4000;

type Trust = { tls?: { ca: string[] } };

export type InstancesCheckOptions = {
  link: {
    view: () => LinkView;
    groupAuthority: () => { holder: string; certificate: string } | undefined;
    peerTls: (url: string) => Trust;
    /** Another linked instance's status, asked with this one's link key. */
    peerStatus: (url: string) => Promise<BackendStatus>;
  };
  sharing: { describe: () => Promise<string>; nearby: () => Promise<Nearby[]> };
  build: () => string | undefined;
  fetch?: typeof fetch;
};

const fingerprint = (pem: string) => new X509Certificate(pem).fingerprint256;

// Whatever answers counts, a redirect or a refusal included; only the connection is checked.
const probe = (options: InstancesCheckOptions, url: string, trust: Trust = {}) =>
  (options.fetch ?? fetch)(`${url}/`, {
    method: 'HEAD',
    redirect: 'manual',
    signal: AbortSignal.timeout(PROBE_MS),
    ...trust,
  }).then(
    () => undefined,
    (error: unknown) => error ?? new Error('No answer.'),
  );

const SKIPPED = new Error('Not tried.');

/**
 * What another instance's certificate checks out against, the way calls to it trust it: the
 * system's authorities, or, for a `.local` name, the group's or another one pinned. All three are
 * tried at once, so one that doesn't answer costs a single wait.
 */
const trustOf = async (options: InstancesCheckOptions, url: string) => {
  const pinned = options.link.peerTls(url);
  const group = options.link.groupAuthority()?.certificate;

  const [system, byGroup, byPins] = await Promise.all([
    probe(options, url),
    pinned.tls && group ? probe(options, url, { tls: { ca: [group] } }) : SKIPPED,
    pinned.tls ? probe(options, url, pinned) : SKIPPED,
  ]);

  if (!system) return { reachable: true, trust: "the system's certificate authorities" };

  if (!byGroup) return { reachable: true, trust: "the group's certificate authority" };

  if (!byPins)
    return { reachable: true, trust: 'a certificate authority a member or linking pinned' };

  const code = certificateError(system);

  return code
    ? { reachable: true, trust: `not trusted here (${code})` }
    : { reachable: false, trust: 'no answer' };
};

// Its status, asked with this instance's link key, says it took the key and which build it runs.
const linkOf = async (options: InstancesCheckOptions, url: string) => {
  try {
    const status = await options.link.peerStatus(url);

    return {
      link: 'accepted',
      build: status.build ?? "an older build that doesn't say; update it",
      ...(status.sharing ? { sharing: status.sharing } : {}),
    };
  } catch (error) {
    return { link: error instanceof Error ? error.message : 'no answer' };
  }
};

const rolesOf = (view: Extract<LinkView, { linked: true }>, url: string, holder?: string) => [
  ...(url === view.self ? ['this instance'] : []),
  ...(url === view.master ? ['leads'] : []),
  ...(url === holder ? ["holds the group's certificate authority"] : []),
];

const checkMember = async (
  options: InstancesCheckOptions,
  view: Extract<LinkView, { linked: true }>,
  member: LinkMember,
): Promise<MemberCheck> => {
  const [trust, link] = await Promise.all([
    trustOf(options, member.url),
    linkOf(options, member.url),
  ]);

  return {
    name: member.name,
    url: member.url,
    roles: rolesOf(view, member.url, options.link.groupAuthority()?.holder),
    ...trust,
    ...link,
  };
};

const groupLine = (options: InstancesCheckOptions, view: LinkView) => {
  if (!view.linked) return 'not linked';

  const authority = options.link.groupAuthority();
  const leads = view.master === view.self ? 'leads the group' : `led by ${view.master}`;

  if (!authority) return `${leads}; no member holds a group certificate authority yet`;

  return `${leads}; the group's certificate authority (SHA-256 ${fingerprint(authority.certificate)}) is held by ${authority.holder === view.self ? 'this instance' : authority.holder}`;
};

const nearbyOf = async (options: InstancesCheckOptions) => {
  try {
    const found = await options.sharing.nearby();

    return { nearby: found.map(({ name, url, linked }) => ({ name, url, linked })) };
  } catch (error) {
    return { nearby: [], nearbyError: error instanceof Error ? error.message : 'Nearby failed.' };
  }
};

/**
 * Checks this instance and every linked one from here, the way calls between them go: whether
 * each answers, what its certificate checks out against, whether it takes this instance's link
 * key, and which build it runs. It reads and asks, and changes nothing. No key or secret is in it.
 */
export const checkInstances = async (options: InstancesCheckOptions): Promise<InstancesReport> => {
  const view = options.link.view();
  const build = options.build();
  const self = view.linked ? view.members.find((member) => member.url === view.self) : undefined;

  const [sharing, members, nearby] = await Promise.all([
    options.sharing.describe(),
    view.linked
      ? Promise.all(view.members.map((member) => checkMember(options, view, member)))
      : [],
    nearbyOf(options),
  ]);

  return {
    self: {
      name: self?.name ?? 'This instance',
      ...(view.linked ? { url: view.self } : {}),
      ...(build ? { build } : {}),
      sharing,
      group: groupLine(options, view),
    },
    members,
    ...nearby,
  };
};
