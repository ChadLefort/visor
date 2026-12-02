import { startPasskeyAuthentication } from './auth-client';

export const assertPasskey = async () => {
  const [{ startAuthentication }, options] = await Promise.all([
    import('@simplewebauthn/browser'),
    startPasskeyAuthentication(),
  ]);

  return startAuthentication({ optionsJSON: options });
};
