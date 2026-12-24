const IDENTITY = /^\s*\d+\) ([0-9A-F]{40}) "(Developer ID Application: .+ \([A-Z0-9]{10}\))"$/gm;

/** The one valid Developer ID identity in `security find-identity`'s output, or the `wanted` one. */
export const developerIdentity = (output: string, wanted?: string) => {
  const found = [...output.matchAll(IDENTITY)].map(([, hash = '', name = '']) => ({ hash, name }));

  const [identity, ...others] = found.filter(
    ({ hash, name }) => !wanted || wanted === hash || wanted === name,
  );

  if (!identity || others.length) {
    const has = found.map(({ hash, name }) => `${name} ${hash}`).join(', ') || 'none';

    throw new Error(
      wanted
        ? `VISOR_SIGN_IDENTITY must name one Developer ID Application identity on this Mac, which has: ${has}.`
        : `Signing needs one Developer ID Application identity, or VISOR_SIGN_IDENTITY set to the name or hash of one, and this Mac has: ${has}.`,
    );
  }

  return wanted ?? identity.name;
};
