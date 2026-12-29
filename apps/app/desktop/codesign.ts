export type SigningIdentity = { hash: string; keychain: string };

export const identityArguments = (identity?: string | SigningIdentity) => {
  if (!identity) return ['--sign', '-'];

  if (typeof identity === 'string') return ['--sign', identity];

  return ['--sign', identity.hash, '--keychain', identity.keychain];
};
