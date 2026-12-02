import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';

const b64url = (bytes: Uint8Array | Buffer | string) => Buffer.from(bytes).toString('base64url');

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest();

const cborHead = (major: number, length: number) => {
  const prefix = major << 5;

  if (length < 24) return Buffer.from([prefix | length]);

  if (length < 256) return Buffer.from([prefix | 24, length]);

  const out = Buffer.alloc(3);

  out[0] = prefix | 25;
  out.writeUInt16BE(length, 1);

  return out;
};

type CborValue = number | string | Uint8Array | Map<number | string, CborValue>;

const encodeCbor = (value: CborValue): Buffer => {
  if (typeof value === 'number') return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);

  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8');

    return Buffer.concat([cborHead(3, bytes.length), bytes]);
  }

  if (value instanceof Uint8Array) return Buffer.concat([cborHead(2, value.length), value]);

  const entries: Buffer[] = [cborHead(5, value.size)];

  for (const [k, v] of value.entries()) entries.push(encodeCbor(k), encodeCbor(v));

  return Buffer.concat(entries);
};

const [KTY, ALG, CRV, X, Y] = [1, 3, -1, -2, -3];
const [EC2, ES256, P256] = [2, -7, 1];
const [USER_PRESENT, USER_VERIFIED, ATTESTED] = [0x01, 0x04, 0x40];

export const createSoftwareAuthenticator = (origin: string, rpId: string) => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const x = Buffer.from(jwk.x!, 'base64url');
  const y = Buffer.from(jwk.y!, 'base64url');
  const credentialId = randomBytes(32);
  const credentialIdB64 = b64url(credentialId);
  let signCount = 0;

  const coseKey = new Map<number | string, CborValue>([
    [KTY, EC2],
    [ALG, ES256],
    [CRV, P256],
    [X, new Uint8Array(x)],
    [Y, new Uint8Array(y)],
  ]);

  const cosePublicKey = encodeCbor(coseKey);

  return {
    register: (challenge: string) => {
      const rpIdHash = sha256(rpId);
      const flags = Buffer.from([USER_PRESENT | USER_VERIFIED | ATTESTED]);
      const counter = Buffer.alloc(4);
      const aaguid = Buffer.alloc(16);
      const credIdLen = Buffer.alloc(2);

      credIdLen.writeUInt16BE(credentialId.length, 0);

      const authData = Buffer.concat([
        rpIdHash,
        flags,
        counter,
        aaguid,
        credIdLen,
        credentialId,
        cosePublicKey,
      ]);

      const attestationObject = encodeCbor(
        new Map<number | string, CborValue>([
          ['fmt', 'none'],
          ['attStmt', new Map()],
          ['authData', new Uint8Array(authData)],
        ]),
      );

      const clientDataJSON = JSON.stringify({
        type: 'webauthn.create',
        challenge,
        origin,
        crossOrigin: false,
      });

      return {
        id: credentialIdB64,
        rawId: credentialIdB64,
        type: 'public-key',
        response: {
          clientDataJSON: b64url(clientDataJSON),
          attestationObject: b64url(attestationObject),
          transports: ['internal'],
        },
        clientExtensionResults: {},
      };
    },
    authenticate: (challenge: string, { userVerified = true }: { userVerified?: boolean } = {}) => {
      signCount += 1;

      const rpIdHash = sha256(rpId);
      const flags = Buffer.from([userVerified ? USER_PRESENT | USER_VERIFIED : USER_PRESENT]);
      const counter = Buffer.alloc(4);

      counter.writeUInt32BE(signCount, 0);

      const authenticatorData = Buffer.concat([rpIdHash, flags, counter]);

      const clientDataJSON = JSON.stringify({
        type: 'webauthn.get',
        challenge,
        origin,
        crossOrigin: false,
      });

      const clientDataHash = sha256(clientDataJSON);
      const signer = createSign('SHA256');

      signer.update(Buffer.concat([authenticatorData, clientDataHash]));

      const signature = signer.sign(privateKey);

      return {
        id: credentialIdB64,
        rawId: credentialIdB64,
        type: 'public-key',
        response: {
          authenticatorData: b64url(authenticatorData),
          clientDataJSON: b64url(clientDataJSON),
          signature: b64url(signature),
        },
        clientExtensionResults: {},
      };
    },
  };
};
