import type { BackendStatus, LinkMember, LinkView } from '@visor/shared/link/link';
import type { Nearby } from '@visor/shared/sharing/sharing';

import { knock } from '~/server/link/peer-call';
import { certificateError } from '~/server/link/tls-errors';
import { certificateFingerprint } from '~/server/sharing/authority';

import type { InstancesReport, MemberCheck } from './check-report';

const PROBE_MS = 4000;

type Trust = { tls?: { ca: string[] } };

export type InstancesCheckOptions = {
  link: {
    view: () => LinkView;
    groupAuthority: () => { holder: string; certificate: string } | undefined;
    peerTls: (url: string) => Trust;
    peerStatus: (url: string) => Promise<BackendStatus>;
  };
  sharing: { describe: () => Promise<string>; nearby: () => Promise<Nearby[]> };
  build: () => string | undefined;
  fetch?: typeof fetch;
};

const probe = (options: InstancesCheckOptions, url: string, trust: Trust = {}) =>
  knock(options.fetch ?? fetch, url, PROBE_MS, trust).then(
    () => undefined,
    (error: unknown) => error ?? new Error('No answer.'),
  );

const SKIPPED = new Error('Not tried.');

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

  if (!byPins) {
    return { reachable: true, trust: 'a certificate authority a member or linking pinned' };
  }

  const code = certificateError(system);

  return code
    ? { reachable: true, trust: `not trusted here (${code})` }
    : { reachable: false, trust: 'no answer' };
};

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

  return `${leads}; the group's certificate authority (SHA-256 ${certificateFingerprint(authority.certificate)}) is held by ${authority.holder === view.self ? 'this instance' : authority.holder}`;
};

const nearbyOf = async (options: InstancesCheckOptions) => {
  try {
    const found = await options.sharing.nearby();

    return { nearby: found.map(({ name, url, linked }) => ({ name, url, linked })) };
  } catch (error) {
    return { nearby: [], nearbyError: error instanceof Error ? error.message : 'Nearby failed.' };
  }
};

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
