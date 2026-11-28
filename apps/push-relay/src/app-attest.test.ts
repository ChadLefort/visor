import { expect, it } from 'bun:test';

import { APPLE_APP_ATTESTATION_ROOT, type AttestationCheck, verifyAttestation } from './app-attest';
import { createTestAuthority } from './app-attest.fixture';
import sample from './app-attest.fixtures.json';

const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, 'base64'));

// A real device's attestation, kept in the test suite of veehaitch/devicecheck-appattest (Apache
// 2.0), which this fixture links to. Its certificate was good for three days in November 2020.
const genuine: AttestationCheck = {
  attestation: bytes(sample.attestation),
  keyId: bytes(sample.keyId),
  clientDataHash: bytes(sample.clientDataHash),
  appId: sample.appId,
  environment: 'development',
  root: APPLE_APP_ATTESTATION_ROOT,
  now: new Date(sample.timestamp),
};

it("takes a real device's attestation, which chains to Apple's root", async () => {
  expect(await verifyAttestation(genuine)).toBe(true);
});

it('refuses a real attestation for another app, environment, key, challenge, day, or root', async () => {
  const authority = await createTestAuthority();

  for (const changed of [
    { appId: 'N4VK8ABGJL.com.visor.ios' },
    { environment: 'production' as const },
    { keyId: new Uint8Array(32) },
    { clientDataHash: new Uint8Array(32) },
    { now: new Date('2026-11-27T00:00:00Z') },
    { root: authority.root },
    { attestation: bytes(sample.attestation).subarray(0, 900) },
  ])
    expect(await verifyAttestation({ ...genuine, ...changed })).toBe(false);
});

const appId = 'N4VK8ABGJL.com.visor.ios';
const clientDataHash = new Uint8Array(32).fill(7);
const now = new Date('2026-11-27T12:00:00Z');

it('takes an attestation only as a genuine device makes it', async () => {
  const authority = await createTestAuthority();

  const check = async (environment: 'development' | 'production', forge = {}) => {
    const made = await authority.attest({ appId, environment, clientDataHash, forge });

    return verifyAttestation({
      attestation: bytes(made.attestation),
      keyId: bytes(made.keyId),
      clientDataHash,
      appId,
      environment,
      root: authority.root,
      now,
    });
  };

  expect(await check('development')).toBe(true);
  expect(await check('production')).toBe(true);

  for (const forge of [
    { counter: 1 },
    { aaguid: new TextEncoder().encode('appattestdevelop') },
    { nonceOver: new Uint8Array(32) },
    { credentialId: new Uint8Array(32) },
    { fmt: 'packed' },
    { issuer: authority.stranger },
  ])
    expect(await check('production', forge)).toBe(false);
});
