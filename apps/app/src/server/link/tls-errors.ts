/** What Bun says when a certificate doesn't check out, as opposed to nothing answering. */
const CERTIFICATE_ERRORS = new Set([
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_SIGNATURE_FAILURE',
  'CERT_UNTRUSTED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

/** The TLS failure a fetch failed with, when that's why. */
export const certificateError = (error: unknown) => {
  const code =
    error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined;

  return code && CERTIFICATE_ERRORS.has(code) ? code : undefined;
};
