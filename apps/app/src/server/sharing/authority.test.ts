import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkServerIdentity } from 'node:tls';

import { UNCONSTRAINED_AUTHORITY } from '~/server/link/unconstrained-authority.fixture';

import {
  AuthoritySchema,
  createAuthority,
  issueLeaf,
  issueOwnLeaf,
  leafServes,
  newServerKey,
} from './authority';
import type { KeyedCertificate } from './authority';

const NOW = Date.parse('2026-11-20T12:00:00Z');
const DAY_MS = 86_400_000;

const openssl = (args: string[]) => execFileSync('openssl', args, { stdio: 'ignore' });

const handshake = async (leaf: KeyedCertificate, ca: string, hostname: string) => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    tls: { cert: leaf.certificate, key: leaf.privateKey },
    fetch: () => new Response('ok'),
  });

  try {
    const response = await fetch(`https://127.0.0.1:${server.port}/`, {
      tls: {
        ca,
        checkServerIdentity: (_host, certificate) => checkServerIdentity(hostname, certificate),
      },
    });

    return await response.text();
  } catch (error) {
    return error instanceof Error && 'code' in error ? String(error.code) : 'refused';
  } finally {
    await server.stop(true);
  }
};

test('an authority is a CA that may only vouch for .local names and private addresses', () => {
  const authority = createAuthority('Visor on Lab Mac', NOW);
  const ca = new X509Certificate(authority.certificate);

  expect(ca.ca).toBe(true);
  expect(ca.subject).toBe('O=Visor\nCN=Visor on Lab Mac');
  expect(ca.verify(ca.publicKey)).toBe(true);
  expect(Date.parse(ca.validTo) - NOW).toBeGreaterThan(3600 * DAY_MS);
  expect(authority.privateKey).toStartWith('-----BEGIN PRIVATE KEY-----');
});

test("a peer's authority is taken only as one certificate Visor's own could be", () => {
  const { certificate } = createAuthority('Visor on Lab Mac', NOW);
  const other = createAuthority('Visor on Mallory', NOW).certificate;
  const taken = (pem: string) => AuthoritySchema.safeParse(pem).success;

  expect(taken(certificate)).toBe(true);
  expect(taken(`\n${certificate.trim()}\n\n`)).toBe(true);
  expect(taken(`${certificate}${other}`)).toBe(false);
  expect(taken(`${certificate}\n${UNCONSTRAINED_AUTHORITY}`)).toBe(false);
  expect(taken(UNCONSTRAINED_AUTHORITY)).toBe(false);
  expect(taken('not a certificate')).toBe(false);
});

test('a leaf is signed for one .local name, for under 398 days', () => {
  const authority = createAuthority('Visor on Lab Mac', NOW);
  const leaf = issueOwnLeaf(authority, { hostname: 'visor-lab.local', now: NOW });
  const certificate = new X509Certificate(leaf.certificate);
  const ca = new X509Certificate(authority.certificate);

  expect(certificate.ca).toBe(false);
  expect(certificate.checkIssued(ca)).toBe(true);
  expect(certificate.verify(ca.publicKey)).toBe(true);
  expect(certificate.subjectAltName).toBe('DNS:visor-lab.local');
  expect(certificate.keyUsage).toEqual(['1.3.6.1.5.5.7.3.1']);
  expect(Date.parse(certificate.validTo) - NOW).toBeLessThan(398 * DAY_MS);
  expect(() =>
    issueLeaf(authority, { publicKey: newServerKey().publicKey, hostname: 'example.com' }),
  ).toThrow('.local');
});

test('a client trusting the authority accepts its leaf for that name only', async () => {
  const authority = createAuthority('Visor on Studio');
  const leaf = issueOwnLeaf(authority, { hostname: 'visor-studio.local' });

  expect(await handshake(leaf, authority.certificate, 'visor-studio.local')).toBe('ok');
  expect(await handshake(leaf, authority.certificate, 'visor-lab.local')).toBe(
    'ERR_TLS_CERT_ALTNAME_INVALID',
  );
  expect(
    await handshake(leaf, createAuthority('Visor on Studio').certificate, 'visor-studio.local'),
  ).not.toBe('ok');
});

test("the authority's constraints hold even for a name it was made to sign", async () => {
  const authority = createAuthority('Visor on Studio');
  const key = newServerKey();
  const root = await mkdtemp(join(tmpdir(), 'visor-authority-'));
  const path = (name: string) => join(root, name);

  try {
    await Promise.all([
      writeFile(path('ca.pem'), authority.certificate),
      writeFile(path('ca-key.pem'), authority.privateKey),
      writeFile(path('key.pem'), key.privateKey),
      writeFile(path('extensions.cnf'), 'subjectAltName=DNS:example.com\n'),
    ]);
    openssl([
      'req',
      '-new',
      '-key',
      path('key.pem'),
      '-subj',
      '/CN=example.com',
      '-out',
      path('leaf.csr'),
    ]);
    openssl([
      'x509',
      '-req',
      '-in',
      path('leaf.csr'),
      '-CA',
      path('ca.pem'),
      '-CAkey',
      path('ca-key.pem'),
      '-set_serial',
      '1',
      '-days',
      '2',
      '-extfile',
      path('extensions.cnf'),
      '-out',
      path('leaf.pem'),
    ]);

    const forged = {
      certificate: await readFile(path('leaf.pem'), 'utf8'),
      privateKey: key.privateKey,
    };

    expect(await handshake(forged, authority.certificate, 'example.com')).toBe(
      'PERMITTED_VIOLATION',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a leaf serves until its name or authority changes, or it nears its end', () => {
  const authority = createAuthority('Visor on Lab Mac', NOW);
  const request = { hostname: 'visor-lab.local', now: NOW };
  const leaf = { ...issueOwnLeaf(authority, request), hostname: request.hostname };

  expect(leafServes(leaf, authority.certificate, request)).toBe(true);
  expect(leafServes(leaf, authority.certificate, { ...request, hostname: 'visor-m4.local' })).toBe(
    false,
  );
  expect(leafServes(leaf, createAuthority('Other', NOW).certificate, request)).toBe(false);
  expect(leafServes(leaf, authority.certificate, { ...request, now: NOW + 380 * DAY_MS })).toBe(
    false,
  );
  expect(leafServes(undefined, authority.certificate, request)).toBe(false);
});
