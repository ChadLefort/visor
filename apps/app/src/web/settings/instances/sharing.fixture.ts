import { networkHostname } from '@visor/shared/sharing/network-names';
import type { SharingView } from '@visor/shared/sharing/sharing';

export const sharing: SharingView = {
  available: true,
  enabled: true,
  state: 'advertising',
  url: 'https://visor-loft.local:3141',
  name: 'loft',
  hostname: 'visor-loft.local',
  usualHost: 'visor-loft.local',
  certificate: 'visor',
  phones: 3,
  publishing: 'bonjour',
  macTrust: 'trusted',
  authority: `1a2b3c4d5e6f7a8b${'0'.repeat(48)}`,
};

export const ANNEX_CA = `9f8e7d6c5b4a3210${'0'.repeat(48)}`;

const nearby = [
  {
    id: 'aaaaaaaaaaaaaaaa',
    name: 'Annex',
    url: 'https://visor-annex.local:3141',
    icon: 'server',
    ca: ANNEX_CA,
    linked: false,
  },
  {
    id: 'bbbbbbbbbbbbbbbb',
    name: 'Studio',
    url: 'https://visor-studio.local:3141',
    ca: 'b'.repeat(64),
    linked: true,
  },
];

export const outgoing = {
  id: 'c'.repeat(32),
  name: 'Annex',
  url: 'https://visor-annex.local:3141',
  icon: 'server',
  code: '482913',
  state: 'confirm',
};

export const sharingBackend = (initial = sharing) => {
  let view = initial;
  let pairing: object = { incoming: [] };
  const sent: [string, unknown][] = [];

  const handle = async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);
    const text = request.method === 'POST' ? await request.text() : '';
    const body = text ? JSON.parse(text) : undefined;

    if (body !== undefined) sent.push([pathname, body]);

    if (pathname === '/api/sharing' && request.method === 'GET') return Response.json(view);

    if (pathname === '/api/sharing/name' && body?.name === 'attic') {
      return Response.json(
        {
          error:
            "The linked group couldn't sign a certificate for visor-attic.local yet, so this instance keeps its current name. Try again in a minute.",
          code: 'invalid-request',
        },
        { status: 400 },
      );
    }

    if (pathname === '/api/sharing/name') {
      return request.method === 'GET'
        ? Response.json(
            searchParams.get('name') === 'tower'
              ? { available: false, suggestion: 'tower-2' }
              : { available: true },
          )
        : Response.json(
            (view = {
              ...view,
              name: body.name,
              hostname: networkHostname(body.name),
              url: `https://${networkHostname(body.name)}:3141`,
            }),
          );
    }

    if (pathname === '/api/sharing/address') {
      return Response.json(
        (view = {
          ...view,
          ...(body.address ? { ownAddress: body.address, url: body.address } : {}),
        }),
      );
    }

    if (pathname === '/api/sharing/nearby') return Response.json(nearby);

    if (pathname === '/api/sharing/phone') {
      return Response.json({
        url: `http://visor-loft.local:3140/phone?code=abcdefghijklmnop&ca=${sharing.authority}`,
        fingerprint: sharing.authority,
        until: Date.now() + 600_000,
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>',
      });
    }

    if (pathname === '/api/link') return Response.json({ linked: false });

    if (pathname === '/api/link/pairing') {
      if (request.method === 'POST') pairing = { outgoing, incoming: [] };

      return Response.json(pairing);
    }

    if (pathname === '/api/link/pairing/match') {
      return Response.json(
        (pairing = { outgoing: { ...outgoing, state: 'waiting' }, incoming: [] }),
      );
    }

    return undefined;
  };

  return { handle, sent };
};
