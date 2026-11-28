// @peculiar/x509 wires its parts together with tsyringe, which needs the Reflect metadata API.
import 'reflect-metadata';

import { BasicConstraintsExtension, X509Certificate } from '@peculiar/x509';
import { decode } from 'cborg';

// Apple's App Attestation Root CA, from
// https://www.apple.com/certificateauthority/Apple_App_Attestation_Root_CA.pem
// SHA-256 of its DER: 1CB9823BA28BA6AD2D33A006941DE2AE4F513EF1D4E831B9F7E0FA7B6242C932.
export const APPLE_APP_ATTESTATION_ROOT = `-----BEGIN CERTIFICATE-----
MIICITCCAaegAwIBAgIQC/O+DvHN0uD7jG5yH2IXmDAKBggqhkjOPQQDAzBSMSYw
JAYDVQQDDB1BcHBsZSBBcHAgQXR0ZXN0YXRpb24gUm9vdCBDQTETMBEGA1UECgwK
QXBwbGUgSW5jLjETMBEGA1UECAwKQ2FsaWZvcm5pYTAeFw0yMDAzMTgxODMyNTNa
Fw00NTAzMTUwMDAwMDBaMFIxJjAkBgNVBAMMHUFwcGxlIEFwcCBBdHRlc3RhdGlv
biBSb290IENBMRMwEQYDVQQKDApBcHBsZSBJbmMuMRMwEQYDVQQIDApDYWxpZm9y
bmlhMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAERTHhmLW07ATaFQIEVwTtT4dyctdh
NbJhFs/Ii2FdCgAHGbpphY3+d8qjuDngIN3WVhQUBHAoMeQ/cLiP1sOUtgjqK9au
Yen1mMEvRq9Sk3Jm5X8U62H+xTD3FE9TgS41o0IwQDAPBgNVHRMBAf8EBTADAQH/
MB0GA1UdDgQWBBSskRBTM72+aEH/pwyp5frq5eWKoTAOBgNVHQ8BAf8EBAMCAQYw
CgYIKoZIzj0EAwMDaAAwZQIwQgFGnByvsiVbpTKwSga0kP0e8EeDS4+sQmTvb7vn
53O5+FRXgeLhpJ06ysC5PrOyAjEAp5U4xDgEgllF7En3VcE3iexZZtKeYnpqtijV
oyFraWVIyd/dganmrduC1bmTBGwD
-----END CERTIFICATE-----`;

// The nonce Apple put in the credential certificate, as a DER sequence holding one octet string.
const NONCE_OID = '1.2.840.113635.100.8.2';
const NONCE_PREFIX = [0x30, 0x24, 0xa1, 0x22, 0x04, 0x20];

const encoder = new TextEncoder();

// The authenticator data's AAGUID says which App Attest environment made the key. Either one is
// Visor, since rpIdHash pins the team and bundle. It needn't match the APNs environment: a Release
// build signed with a Development profile attests in production but gets development tokens.
const AAGUIDS = [
  encoder.encode('appattestdevelop'),
  new Uint8Array([...encoder.encode('appattest'), 0, 0, 0, 0, 0, 0, 0]),
];

export type AttestationCheck = {
  attestation: Uint8Array;
  /** The key's identifier as App Attest gave it: SHA-256 of its public key. */
  keyId: Uint8Array;
  clientDataHash: Uint8Array;
  /** Team identifier and bundle identifier, as `N4VK8ABGJL.com.visor.ios`. */
  appId: string;
  /** The CA the chain must end at, as PEM: Apple's App Attestation Root CA outside tests. */
  root: string;
  now: Date;
};

const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

const equal = (left: Uint8Array, right: Uint8Array) =>
  left.length === right.length && left.every((byte, index) => byte === right[index]);

const isBytes = (value: unknown): value is Uint8Array => value instanceof Uint8Array;

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && key in value
    ? (value as Record<string, unknown>)[key]
    : undefined;

const parsed = (bytes: Uint8Array) => {
  const object: unknown = decode(bytes);
  const x5c = field(field(object, 'attStmt'), 'x5c');
  const authData = field(object, 'authData');

  if (field(object, 'fmt') !== 'apple-appattest' || !isBytes(authData) || !Array.isArray(x5c))
    return undefined;

  const [leaf, intermediate, ...more] = x5c;

  return isBytes(leaf) && isBytes(intermediate) && !more.length
    ? { authData, leaf, intermediate }
    : undefined;
};

// Each certificate signed by the next and in date, ending at the root, which only issues CAs.
const chained = async (
  leaf: X509Certificate,
  intermediate: X509Certificate,
  check: AttestationCheck,
) =>
  Boolean(intermediate.getExtension(BasicConstraintsExtension)?.ca) &&
  (await leaf.verify({ publicKey: intermediate.publicKey, date: check.now })) &&
  (await intermediate.verify({
    publicKey: new X509Certificate(check.root).publicKey,
    date: check.now,
  }));

const publicKeyOf = async (certificate: X509Certificate) => {
  const key = await crypto.subtle.importKey(
    'spki',
    certificate.publicKey.rawData,
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['verify'],
  );

  return new Uint8Array(await crypto.subtle.exportKey('raw', key));
};

// rpIdHash (32), flags (1), counter (4), AAGUID (16), credential id length (2), credential id.
const authenticatorData = (authData: Uint8Array) => {
  if (authData.length < 55) return undefined;

  const view = new DataView(authData.buffer, authData.byteOffset, authData.byteLength);
  const idLength = view.getUint16(53);

  return {
    rpIdHash: authData.subarray(0, 32),
    counter: view.getUint32(33),
    aaguid: authData.subarray(37, 53),
    credentialId: authData.subarray(55, 55 + idLength),
  };
};

const attested = async (check: AttestationCheck) => {
  const attestation = parsed(check.attestation);

  if (!attestation) return false;

  const leaf = new X509Certificate(new Uint8Array(attestation.leaf));
  const intermediate = new X509Certificate(new Uint8Array(attestation.intermediate));
  const data = authenticatorData(attestation.authData);
  const nonce = leaf.getExtension(NONCE_OID)?.value;

  if (!data || !nonce || !(await chained(leaf, intermediate, check))) return false;

  const expected = await sha256(new Uint8Array([...attestation.authData, ...check.clientDataHash]));

  return (
    equal(new Uint8Array(nonce), new Uint8Array([...NONCE_PREFIX, ...expected])) &&
    equal(await sha256(await publicKeyOf(leaf)), check.keyId) &&
    equal(data.rpIdHash, await sha256(encoder.encode(check.appId))) &&
    data.counter === 0 &&
    AAGUIDS.some((aaguid) => equal(data.aaguid, aaguid)) &&
    equal(data.credentialId, check.keyId)
  );
};

/**
 * Whether an App Attest attestation proves the key `keyId` names was made by `appId` on a genuine
 * Apple device, in either App Attest environment, for `clientDataHash`, as Apple's "Validating apps that connect
 * to your server" lays out. Anything that doesn't parse proves nothing.
 */
export const verifyAttestation = (check: AttestationCheck) => attested(check).catch(() => false);
