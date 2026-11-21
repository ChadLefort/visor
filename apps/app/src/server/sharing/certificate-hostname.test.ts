import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { certificateHostname } from './rules';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const certificate = async (names: string) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-sharing-name-'));

  roots.push(root);
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '2',
      '-subj',
      '/CN=pi',
      '-addext',
      `subjectAltName=${names}`,
      '-keyout',
      join(root, 'key.pem'),
      '-out',
      join(root, 'cert.pem'),
    ],
    { stdio: 'ignore' },
  );

  return join(root, 'cert.pem');
};

test('sharing takes its name from the certificate, so a second Mac keeps its own', async () => {
  expect(await certificateHostname(await certificate('DNS:visor-imac.local,IP:10.0.5.126'))).toBe(
    'visor-imac.local',
  );
  expect(await certificateHostname(await certificate('IP:10.0.5.126'))).toBeUndefined();
  expect(await certificateHostname('/no/such/file.pem')).toBeUndefined();
});
