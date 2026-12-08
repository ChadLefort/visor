// oxlint-disable-next-line visor/comments -- HTTP hop-by-hop headers
// Hop-by-hop headers, and the length, which the body a proxy streams on may no longer match.
export const HOP_HEADERS = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
];
