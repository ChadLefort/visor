import { createHash } from 'node:crypto';

export type RexEndpoint = { user?: string; host: string; port?: number };

// oxlint-disable-next-line visor/comments
// Only what an SSH address needs, so nothing in Rex's host list reaches ssh as an option, a
// % token or a variable.
const ENDPOINT =
  /^ssh:\/\/(?:([A-Za-z0-9._][A-Za-z0-9._-]{0,63})@)?([A-Za-z0-9][A-Za-z0-9.-]{0,252})(?::([1-9][0-9]{0,4}))?$/;

export const parseEndpoint = (text: string): RexEndpoint | undefined => {
  const match = ENDPOINT.exec(text);

  if (!match?.[2]) return undefined;

  const port = match[3] === undefined ? undefined : Number(match[3]);

  if (port !== undefined && port > 65_535) return undefined;

  return {
    ...(match[1] ? { user: match[1] } : {}),
    host: match[2],
    ...(port === undefined ? {} : { port }),
  };
};

export const firstEndpoint = (texts: readonly string[]) =>
  texts.map(parseEndpoint).find((endpoint) => endpoint !== undefined);

export const destination = ({ user, host }: RexEndpoint) => (user ? `${user}@${host}` : host);

const normalized = ({ user, host, port }: RexEndpoint) =>
  `${user ?? ''}@${host.toLowerCase()}:${port ?? 22}`;

export const shortHash = (text: string) =>
  createHash('sha256').update(text).digest('hex').slice(0, 16);

export const endpointKey = (endpoint: RexEndpoint) => shortHash(normalized(endpoint));

export const sameEndpoint = (a: RexEndpoint, b: RexEndpoint) => normalized(a) === normalized(b);
