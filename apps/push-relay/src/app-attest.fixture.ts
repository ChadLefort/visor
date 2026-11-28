import 'reflect-metadata';

import {
  BasicConstraintsExtension,
  Extension,
  type X509Certificate,
  X509CertificateGenerator,
} from '@peculiar/x509';
import type { ApnsEnvironment } from '@visor/shared/push';
import { encode } from 'cborg';

const encoder = new TextEncoder();

const keys = (namedCurve: 'P-256' | 'P-384') =>
  crypto.subtle.generateKey({ name: 'ECDSA', namedCurve }, true, ['sign', 'verify']);

const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

const AAGUIDS: Record<ApnsEnvironment, Uint8Array> = {
  development: encoder.encode('appattestdevelop'),
  production: new Uint8Array([...encoder.encode('appattest'), 0, 0, 0, 0, 0, 0, 0]),
};

const valid = {
  notBefore: new Date('2026-11-01T00:00:00Z'),
  notAfter: new Date('2026-12-31T00:00:00Z'),
};

type Attest = {
  appId: string;
  environment: ApnsEnvironment;
  clientDataHash: Uint8Array;
  /** What to change from what a genuine device would make. */
  forge?: {
    counter?: number;
    aaguid?: Uint8Array;
    /** The client data hash the certificate's nonce covers. */
    nonceOver?: Uint8Array;
    credentialId?: Uint8Array;
    fmt?: string;
    /** A CA that isn't the authority's own signs the device's certificate. */
    issuer?: { certificate: X509Certificate; key: CryptoKey };
  };
};

const ca = async (name: string, issuer?: { certificate: X509Certificate; key: CryptoKey }) => {
  const pair = await keys('P-384');
  const common = {
    ...valid,
    signingAlgorithm: { name: 'ECDSA', hash: 'SHA-384' },
    extensions: [new BasicConstraintsExtension(true, undefined, true)],
  };

  const certificate = issuer
    ? await X509CertificateGenerator.create({
        ...common,
        subject: name,
        issuer: issuer.certificate.subject,
        publicKey: pair.publicKey,
        signingKey: issuer.key,
      })
    : await X509CertificateGenerator.createSelfSigned({ ...common, name, keys: pair });

  return { certificate, key: pair.privateKey };
};

/**
 * A stand-in for Apple's App Attest service: its own root and intermediate CA, and attestations
 * built as a device builds them, valid through November and December 2026.
 */
export const createTestAuthority = async () => {
  const root = await ca('CN=Test App Attestation Root CA');
  const intermediate = await ca('CN=Test App Attestation CA 1', root);
  const stranger = await ca('CN=Someone Else CA');

  return {
    root: root.certificate.toString('pem'),
    stranger,
    attest: async ({ appId, environment, clientDataHash, forge = {} }: Attest) => {
      const device = await keys('P-256');
      const point = new Uint8Array(await crypto.subtle.exportKey('raw', device.publicKey));
      const keyId = await sha256(point);
      const credentialId = forge.credentialId ?? keyId;
      const counter = new Uint8Array(4);

      new DataView(counter.buffer).setUint32(0, forge.counter ?? 0);

      const authData = new Uint8Array([
        ...(await sha256(encoder.encode(appId))),
        0x40,
        ...counter,
        ...(forge.aaguid ?? AAGUIDS[environment]),
        0,
        credentialId.length,
        ...credentialId,
      ]);

      const nonce = await sha256(
        new Uint8Array([...authData, ...(forge.nonceOver ?? clientDataHash)]),
      );

      const issuer = forge.issuer ?? intermediate;

      const leaf = await X509CertificateGenerator.create({
        ...valid,
        subject: `CN=${Buffer.from(keyId).toString('hex')}`,
        issuer: issuer.certificate.subject,
        publicKey: device.publicKey,
        signingKey: issuer.key,
        signingAlgorithm: { name: 'ECDSA', hash: 'SHA-256' },
        extensions: [
          new Extension(
            '1.2.840.113635.100.8.2',
            false,
            new Uint8Array([0x30, 0x24, 0xa1, 0x22, 0x04, 0x20, ...nonce]),
          ),
        ],
      });

      const attestation = encode({
        fmt: forge.fmt ?? 'apple-appattest',
        attStmt: {
          x5c: [new Uint8Array(leaf.rawData), new Uint8Array(intermediate.certificate.rawData)],
          receipt: new Uint8Array(8),
        },
        authData,
      });

      return { keyId: base64(keyId), attestation: base64(attestation) };
    },
  };
};
