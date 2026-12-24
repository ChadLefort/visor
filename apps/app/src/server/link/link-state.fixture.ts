import { createMemorySecretRows } from '~/server/database/secret-rows';
import { createSerial } from '~/server/runtime/serialize';

import { savedConfig } from './config';
import { sealGroup } from './group-document';
import type { LinkService } from './service';
import { createNonces, newSigningKeys, signedHeaders } from './signing';
import type { SigningKeys } from './signing';
import type { LinkOptions, LinkState } from './trade';

export const quietLinkParts = {
  authority: async () => undefined,
  holdAuthority: async () => undefined,
  host: async () => undefined,
  nowItems: async () => ({ items: [] }),
  heardNow: () => {},
  vms: () => [],
  loadVms: async () => {},
  frameChat: async () => undefined,
  records: {},
  about: async () => ({}),
} satisfies Partial<LinkOptions>;

export const LOCAL = 'https://local.example';
export const REMOTE = 'https://remote.example';

export const sealedGroup = (members: { url: string; name: string }[]) => {
  const keys = new Map(members.map((member) => [member.url, newSigningKeys()]));
  const [leader] = members;

  if (!leader) throw new Error('A group needs a leader.');

  const signing = (url: string) => {
    const pair = keys.get(url);

    if (!pair) throw new Error(`${url} is not in the group.`);

    return pair;
  };

  return {
    signing,
    group: sealGroup(signing(leader.url), {
      master: leader.url,
      members: members.map((member) => ({ ...member, key: signing(member.url).publicKey })),
      version: 1,
      handoffs: [],
    }),
  };
};

export const savedLinks = (members: { url: string; name: string }[]) => {
  const { group, signing } = sealedGroup(members);
  const signer = (self: string) => ({ self, signing: signing(self) });

  return {
    group,
    signer,
    row: (self: string) => savedConfig({ ...signer(self), group, shared: {}, invites: [] }),
  };
};

export const signedPost = (
  signer: { self: string; signing: SigningKeys },
  origin: string,
  path: string,
  body: string,
  now = Date.now(),
) => signedHeaders(signer, { method: 'POST', origin, path, body }, now);

const requestUrl = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

export const receivedCall = (
  service: Pick<LinkService, 'claimed' | 'verified'>,
  input: string | URL | Request,
  init?: RequestInit,
) => {
  const url = new URL(requestUrl(input));
  const headers = new Headers(init?.headers);
  const text = typeof init?.body === 'string' ? init.body : '';

  const caller = service.claimed(headers)
    ? service.verified({
        method: init?.method ?? 'POST',
        path: `${url.pathname}${url.search}`,
        headers,
        body: new TextEncoder().encode(text),
      })
    : undefined;

  return { url, caller, body: JSON.parse(text || '{}') as unknown };
};

export const linkedState = (
  answer: () => Response = () => Response.json({ conversations: [] }),
) => {
  const { group, signing } = sealedGroup([
    { name: 'Local', url: LOCAL },
    { name: 'Remote', url: REMOTE },
  ]);

  const requests: { url: string; init?: RequestInit }[] = [];
  const response = { value: answer, before: () => {} };

  const fakeFetch: typeof fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: requestUrl(input), init });
      response.before();

      return response.value();
    },
    { preconnect: fetch.preconnect },
  );

  const state: LinkState = {
    now: Date.now,
    nonces: createNonces(Date.now),
    rejected: new Map(),
    vms: new Map(),
    serial: createSerial(),
    changed: async () => {},
    options: {
      ...quietLinkParts,
      row: createMemorySecretRows()('link'),
      fields: {},
      own: async () => ({ name: 'Local' }),
      setInstances: async () => {},
      fetch: fakeFetch,
    },
    config: { self: LOCAL, signing: signing(LOCAL), shared: {}, invites: [], group },
  };

  return { state, requests, response, remote: { self: REMOTE, signing: signing(REMOTE) } };
};
