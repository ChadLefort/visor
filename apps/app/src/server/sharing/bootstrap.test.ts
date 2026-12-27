import { expect, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';

import { iconPng } from '@visor/brand/image.node';
import { BOOTSTRAP_PORT } from '@visor/shared/network';

import { createAuthority } from './authority';
import { createBootstrap } from './bootstrap';
import { publicAuthority } from './certificates';

const authority = createAuthority('Visor on Lab Mac');

const material = {
  name: 'Lab Mac',
  label: 'Visor on Lab Mac',
  url: 'https://visor-lab.local:3141',
  hostname: 'visor-lab.local',
  address: '10.0.1.20',
  authority: publicAuthority(authority.certificate),
};

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_1 like Mac OS X) Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15) Chrome/140.0 Mobile Safari/537.36';

const fixture = () => {
  let now = Date.parse('2026-11-20T12:00:00Z');
  let setUp = 0;
  let handler: ((request: Request, client: string) => Response | Promise<Response>) | undefined;
  const listened: { hostname: string; port: number }[] = [];

  const bootstrap = createBootstrap({
    now: () => now,
    onSetUp: () => setUp++,
    listen: (options) => {
      listened.push({ hostname: options.hostname, port: options.port });
      handler = (request, client) =>
        options.fetch(request, { requestIP: () => ({ address: client }) });

      return { stop: () => undefined };
    },
  });

  const get = async (
    path: string,
    { client = '10.0.1.50', host = `visor-lab.local:${BOOTSTRAP_PORT}`, agent = IPHONE } = {},
  ) =>
    (await handler?.(
      new Request(`http://${host}${path}`, { headers: { host, 'user-agent': agent } }),
      client,
    )) ?? new Response(null, { status: 599 });

  return {
    bootstrap,
    get,
    listened,
    setUp: () => setUp,
    later: (ms: number) => {
      now += ms;
    },
  };
};

const codeOf = (url: string | undefined) =>
  new URL(url ?? 'http://x/').searchParams.get('code') ?? '';

test('it serves only at the LAN address, on 3140, while there is something to serve', () => {
  const f = fixture();

  expect(f.bootstrap.issue()).toBeUndefined();
  f.bootstrap.update(material);
  expect(f.listened).toEqual([{ hostname: '10.0.1.20', port: BOOTSTRAP_PORT }]);
  expect(f.bootstrap.issue()?.url).toMatch(
    /^http:\/\/10\.0\.1\.20:3140\/phone\?code=[\w-]{16}&ca=[0-9a-f]{64}$/,
  );
});

test('the setup page, profile and certificate need a live code, from one device', async () => {
  const f = fixture();

  f.bootstrap.update(material);

  const code = codeOf(f.bootstrap.issue()?.url);
  const page = await f.get(`/phone?code=${code}`);
  const body = await page.text();

  expect(page.status).toBe(200);
  expect(page.headers.get('content-security-policy')).toContain(
    'img-src https://visor-lab.local:3141',
  );
  expect(body).toContain('Set up this iPhone');
  expect(body).toContain(`visor://pair?origin=${encodeURIComponent(material.url)}&amp;ca=`);
  expect(body).toContain(
    `&amp;caUrl=${encodeURIComponent(`http://visor-lab.local:3140/phone/ca.der?code=${code}`)}`,
  );
  expect(body).toContain('sign in with your Visor password');

  const profile = await f.get(`/phone/visor.mobileconfig?code=${code}`);
  const plist = await profile.text();

  expect(profile.headers.get('content-type')).toBe('application/x-apple-aspen-config');
  expect(plist).toContain('com.apple.security.root');
  expect(plist).toContain('com.apple.webClip.managed');
  expect(plist).toContain(Buffer.from(material.authority.der).toString('base64'));
  expect(plist).toContain('<string>https://visor-lab.local:3141</string>');
  expect(plist).toContain(`<data>${Buffer.from(iconPng(180)).toString('base64')}</data>`);

  const der = new Uint8Array(await (await f.get(`/phone/ca.der?code=${code}`)).arrayBuffer());

  expect(new X509Certificate(der).fingerprint256).toBe(material.authority.fingerprint);
  expect(await (await f.get(`/phone/ca.pem?code=${code}`)).text()).toBe(authority.certificate);
  expect(f.setUp()).toBe(1);

  expect((await f.get(`/phone?code=${code}`, { client: '10.0.1.66' })).status).toBe(403);
  expect((await f.get('/phone?code=guessed')).status).toBe(403);
  f.later(10 * 60_000);
  expect((await f.get(`/phone?code=${code}`)).status).toBe(403);
});

test('Android gets the certificate to install, and nothing else is served', async () => {
  const f = fixture();

  f.bootstrap.update(material);

  const code = codeOf(f.bootstrap.issue()?.url);

  expect(await (await f.get(`/phone?code=${code}`, { agent: ANDROID })).text()).toContain(
    'visor-lab.crt',
  );
  expect((await f.get(`/api/sharing?code=${code}`)).status).toBe(404);
  expect((await f.get(`/phone?code=${code}`, { host: 'evil.example:3140' })).status).toBe(404);
  expect((await f.get(`/phone?code=${code}`, { host: `10.0.1.20:${BOOTSTRAP_PORT}` })).status).toBe(
    200,
  );
});

test('a flood is turned away', async () => {
  const f = fixture();

  f.bootstrap.update(material);

  const statuses = await Promise.all(
    Array.from({ length: 125 }, async () => (await f.get('/phone')).status),
  );

  expect(statuses.filter((status) => status === 429)).toHaveLength(5);
});
