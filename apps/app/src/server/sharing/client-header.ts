import { randomBytes } from 'node:crypto';

/**
 * Who the proxy is passing a request along for. Sign-in attempts are counted per client, and
 * every proxied request reaches the backend from loopback, so the proxy names the client itself.
 * The proxy never forwards one it was sent, and signs its own with a secret only this process
 * knows, so another program on this machine can't name a client either.
 */
const SHARING_CLIENT_HEADER = 'x-visor-client';
const SHARING_PROOF = randomBytes(18).toString('base64url');

export const sharingClientHeader = (client: string) => ({
  [SHARING_CLIENT_HEADER]: `${SHARING_PROOF} ${client}`,
});

export const sharingClient = (headers: Headers) => {
  const [proof, client] = headers.get(SHARING_CLIENT_HEADER)?.split(' ') ?? [];

  return proof === SHARING_PROOF ? client : undefined;
};
