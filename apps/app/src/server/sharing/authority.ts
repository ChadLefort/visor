import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  sign,
  X509Certificate,
} from 'node:crypto';
import { isIP } from 'node:net';

import { PEM_MAX } from '@visor/shared/certificates';
import * as z from 'zod';

import {
  bitString,
  boolean,
  children,
  context,
  contextPrimitive,
  integer,
  octetString,
  oid,
  sequence,
  set,
  smallInteger,
  time,
  utf8String,
} from './der';
import { LOCAL_HOSTNAME } from './rules';

/** A certificate authority Visor made, or a certificate it issued, with its private key, as PEM. */
export type KeyedCertificate = { certificate: string; privateKey: string };

const DAY_MS = 86_400_000;
const AUTHORITY_DAYS = 3650;

/**
 * Apple accepts at most 825 days for a server certificate from an authority someone added; a year
 * and a month keeps under every browser's limit, and Visor renews a month before it ends.
 */
const LEAF_DAYS = 397;
const RENEW_DAYS = 30;

const ECDSA_SHA256 = sequence(oid('1.2.840.10045.4.3.2'));

const EXTENSION = {
  subjectKeyIdentifier: '2.5.29.14',
  keyUsage: '2.5.29.15',
  subjectAltName: '2.5.29.17',
  basicConstraints: '2.5.29.19',
  nameConstraints: '2.5.29.30',
  authorityKeyIdentifier: '2.5.29.35',
  extendedKeyUsage: '2.5.29.37',
};

const extension = (id: string, critical: boolean, value: Uint8Array) =>
  sequence(oid(id), ...(critical ? [boolean(true)] : []), octetString(value));

const distinguishedName = (commonName: string) =>
  sequence(
    set(sequence(oid('2.5.4.10'), utf8String('Visor'))),
    set(sequence(oid('2.5.4.3'), utf8String(commonName))),
  );

const ipv6Bytes = (address: string) => {
  const [head = '', tail] = address.split('::');
  const groups = (part: string) => (part ? part.split(':') : []);
  const left = groups(head);
  const right = tail === undefined ? [] : groups(tail);
  const all = [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right];

  return Uint8Array.from(
    all.flatMap((group) => {
      const value = Number.parseInt(group, 16);

      return [value >> 8, value & 0xff];
    }),
  );
};

const addressBytes = (address: string) =>
  isIP(address) === 4 ? Uint8Array.from(address.split('.').map(Number)) : ipv6Bytes(address);

const mask = (size: number, prefix: number) =>
  Uint8Array.from({ length: size }, (_, index) => {
    const bits = Math.min(8, Math.max(0, prefix - index * 8));

    return (0xff00 >> bits) & 0xff;
  });

/**
 * Where Visor's authority may vouch: `.local` names and the private, link-local and loopback
 * ranges, so its key, even leaked, can't vouch for any other site. Its certificates name only a
 * `.local` name, no addresses: Bun's TLS refuses a certificate naming an address under an authority
 * that constrains them, and what reaches Visor by address pins its certificate instead.
 */
const PERMITTED_NAMES = ['local', '.local'];

const PERMITTED_RANGES: [string, number][] = [
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['127.0.0.0', 8],
  ['fc00::', 7],
  ['fe80::', 10],
  ['::1', 128],
];

const nameConstraints = () =>
  sequence(
    context(
      0,
      ...PERMITTED_NAMES.map((name) =>
        sequence(contextPrimitive(2, new TextEncoder().encode(name))),
      ),
      ...PERMITTED_RANGES.map(([base, prefix]) => {
        const bytes = addressBytes(base);

        return sequence(
          contextPrimitive(7, Uint8Array.from([...bytes, ...mask(bytes.length, prefix)])),
        );
      }),
    ),
  );

const serialNumber = () => {
  const bytes = randomBytes(16);

  bytes[0] = (bytes[0] ?? 0) & 0x7f;

  return integer(bytes);
};

const spkiOf = (key: KeyObject) => new Uint8Array(key.export({ type: 'spki', format: 'der' }));

// RFC 5280's first method: the SHA-1 of the public key's bits.
const keyIdentifier = (spki: Uint8Array) => {
  const [, bits] = children(children(spki)[0]?.body ?? new Uint8Array());

  return new Uint8Array(
    createHash('sha1')
      .update((bits?.body ?? new Uint8Array()).subarray(1))
      .digest(),
  );
};

const pem = (label: string, der: Uint8Array) =>
  `-----BEGIN ${label}-----\n${(
    Buffer.from(der)
      .toString('base64')
      .match(/.{1,64}/g) ?? []
  ).join('\n')}\n-----END ${label}-----\n`;

const certificateDer = (certificate: string) =>
  new Uint8Array(new X509Certificate(certificate).raw);

type CertificateParts = {
  issuer: Uint8Array;
  subject: Uint8Array;
  spki: Uint8Array;
  notBefore: Date;
  notAfter: Date;
  extensions: Uint8Array[];
  signer: KeyObject;
};

const signCertificate = (parts: CertificateParts) => {
  const tbs = sequence(
    context(0, smallInteger(2)),
    serialNumber(),
    ECDSA_SHA256,
    parts.issuer,
    sequence(time(parts.notBefore), time(parts.notAfter)),
    parts.subject,
    parts.spki,
    context(3, sequence(...parts.extensions)),
  );

  const signature = new Uint8Array(sign('sha256', tbs, parts.signer));

  return pem('CERTIFICATE', sequence(tbs, ECDSA_SHA256, bitString(signature)));
};

/** A certificate's SHA-256 as Node writes it, which link codes hash, so it must never change. */
export const certificateFingerprint = (pem: string) => new X509Certificate(pem).fingerprint256;

const newKeys = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });

/**
 * A new certificate authority, named for the instance it's on, like "Visor on Lab Mac", which phones
 * show when you trust it. It lasts ten years and may only vouch for `.local` names and private
 * addresses.
 */
export const createAuthority = (label: string, now = Date.now()): KeyedCertificate => {
  const { publicKey, privateKey } = newKeys();
  const spki = spkiOf(publicKey);
  const name = distinguishedName(label.slice(0, 64));

  const certificate = signCertificate({
    issuer: name,
    subject: name,
    spki,
    notBefore: new Date(now - DAY_MS),
    notAfter: new Date(now + AUTHORITY_DAYS * DAY_MS),
    signer: privateKey,
    extensions: [
      extension(EXTENSION.basicConstraints, true, sequence(boolean(true), smallInteger(0))),
      // keyCertSign and cRLSign.
      extension(EXTENSION.keyUsage, true, bitString(Uint8Array.of(0x06), 1)),
      extension(EXTENSION.subjectKeyIdentifier, false, octetString(keyIdentifier(spki))),
      extension(EXTENSION.nameConstraints, true, nameConstraints()),
    ],
  });

  return {
    certificate,
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
};

/** A new key for a server certificate, and its public half as SPKI DER to send for signing. */
export const newServerKey = () => {
  const { publicKey, privateKey } = newKeys();

  return {
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKey: spkiOf(publicKey),
  };
};

export type LeafRequest = {
  /** The server's public key as SPKI DER. */
  publicKey: Uint8Array;
  hostname: string;
  now?: number;
};

const tbsFields = (certificate: string) => {
  const [tbs] = children(children(certificateDer(certificate))[0]?.body ?? new Uint8Array());

  return children(tbs?.body ?? new Uint8Array());
};

const sameBytes = (left: Uint8Array, right: Uint8Array) =>
  left.length === right.length && left.every((byte, index) => byte === right[index]);

const CONSTRAINTS_OID = oid(EXTENSION.nameConstraints);

/**
 * Whether a certificate is an authority held, critically, to exactly the names Visor's own may
 * vouch for. Another instance's authority is pinned, served and trusted only when it is, so one
 * that could vouch for any site never reaches a keychain or a phone.
 */
const isVisorAuthority = (certificate: string) => {
  try {
    if (!new X509Certificate(certificate).ca) return false;

    const [extensions] = children(
      tbsFields(certificate).find((field) => field.tag === 0xa3)?.body ?? new Uint8Array(),
    );

    return children(extensions?.body ?? new Uint8Array()).some((item) => {
      const [id, critical, value] = children(item.body);

      return (
        id !== undefined &&
        sameBytes(id.whole, CONSTRAINTS_OID) &&
        critical?.tag === 0x01 &&
        critical.body[0] === 0xff &&
        value !== undefined &&
        sameBytes(value.body, nameConstraints())
      );
    });
  } catch {
    return false;
  }
};

// Node reads only a PEM's first certificate while TLS trusts every one, so a second could ride in
// behind one that checks out.
const ONE_CERTIFICATE = /^\s*-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----\s*$/;

/** A certificate authority held to what Visor's own may vouch for; no other is taken from a peer. */
export const AuthoritySchema = z
  .string()
  .max(PEM_MAX)
  .regex(ONE_CERTIFICATE)
  .refine(isVisorAuthority);

/**
 * A server certificate for `hostname`, signed by `authority` without checking the name, which
 * `issueLeaf` does first. Tests sign past it to prove the authority's constraints hold.
 */
export const signServerCertificate = (
  authority: KeyedCertificate,
  { publicKey, hostname, now = Date.now() }: LeafRequest,
) => {
  const ca = new X509Certificate(authority.certificate);
  // Version, serial, algorithm, issuer, validity, subject, then the key.
  const fields = tbsFields(authority.certificate);
  const subject = fields[5]?.whole;
  const authoritySpki = fields[6]?.whole;

  if (!subject || !authoritySpki) throw new Error('Unreadable certificate authority.');

  // Parsed once, so a key that isn't one fails here and not in a browser.
  const spki = spkiOf(
    createPublicKey({ key: Buffer.from(publicKey), format: 'der', type: 'spki' }),
  );

  return signCertificate({
    issuer: subject,
    subject: distinguishedName(hostname),
    spki,
    notBefore: new Date(now - DAY_MS),
    notAfter: new Date(Math.min(now + LEAF_DAYS * DAY_MS, Date.parse(ca.validTo))),
    signer: createPrivateKey(authority.privateKey),
    extensions: [
      extension(EXTENSION.basicConstraints, true, sequence()),
      // digitalSignature, which ECDHE needs.
      extension(EXTENSION.keyUsage, true, bitString(Uint8Array.of(0x80), 7)),
      // serverAuth.
      extension(EXTENSION.extendedKeyUsage, false, sequence(oid('1.3.6.1.5.5.7.3.1'))),
      extension(
        EXTENSION.subjectAltName,
        false,
        sequence(contextPrimitive(2, new TextEncoder().encode(hostname))),
      ),
      extension(EXTENSION.subjectKeyIdentifier, false, octetString(keyIdentifier(spki))),
      extension(
        EXTENSION.authorityKeyIdentifier,
        false,
        sequence(contextPrimitive(0, keyIdentifier(authoritySpki))),
      ),
    ],
  });
};

/** A server certificate for one `.local` name, signed by `authority`. */
export const issueLeaf = (authority: KeyedCertificate, request: LeafRequest) => {
  if (!LOCAL_HOSTNAME.test(request.hostname))
    throw new Error('A Visor certificate covers one .local name only.');

  return signServerCertificate(authority, request);
};

/** A server key's public half as SPKI DER, as a certificate request carries it. */
export const publicKeyOf = (privateKey: string) =>
  spkiOf(createPublicKey(createPrivateKey(privateKey)));

/** SHA-256 of a server key's SPKI DER, lowercase hex: what a wall frame pins across renewals. */
export const keyFingerprint = (privateKey: string) =>
  createHash('sha256').update(publicKeyOf(privateKey)).digest('hex');

/** A certificate for this server, signed here, for `privateKey` or a new key. */
export const issueOwnLeaf = (
  authority: KeyedCertificate,
  request: Omit<LeafRequest, 'publicKey'>,
  privateKey = newServerKey().privateKey,
): KeyedCertificate => ({
  certificate: issueLeaf(authority, { ...request, publicKey: publicKeyOf(privateKey) }),
  privateKey,
});

/** A server certificate Visor holds, with the name it was issued for. */
export type ServerCertificate = KeyedCertificate & { hostname: string };

/**
 * Whether a certificate this server holds still serves: issued by `authority`, for this name, its
 * key matching, and not within a month of ending.
 */
export const leafServes = (
  leaf: ServerCertificate | undefined,
  authority: string,
  { hostname, now = Date.now() }: Omit<LeafRequest, 'publicKey'>,
) => {
  if (!leaf || leaf.hostname !== hostname) return false;

  try {
    const certificate = new X509Certificate(leaf.certificate);
    const issuer = new X509Certificate(authority);

    return (
      certificate.checkIssued(issuer) &&
      certificate.verify(issuer.publicKey) &&
      certificate.checkHost(hostname, { subject: 'never', wildcards: false }) !== undefined &&
      certificate.checkPrivateKey(createPrivateKey(leaf.privateKey)) &&
      Date.parse(certificate.validTo) - now > RENEW_DAYS * DAY_MS
    );
  } catch {
    return false;
  }
};
