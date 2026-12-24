/** The environment for build tools, which run code from every package and need no Apple sign-in. */
export const withoutNotaryCredentials = ({
  APPLE_ID: _id,
  APPLE_APP_PASSWORD: _password,
  APPLE_TEAM_ID: _team,
  ...env
}: NodeJS.ProcessEnv) => env;

export const notaryCredentials = (profile?: string, env: NodeJS.ProcessEnv = process.env) => {
  const keychainProfile = profile ?? env.APPLE_NOTARY_PROFILE;
  const { APPLE_ID, APPLE_APP_PASSWORD, APPLE_TEAM_ID } = env;

  if (keychainProfile) return ['--keychain-profile', keychainProfile];

  if (APPLE_ID && APPLE_APP_PASSWORD && APPLE_TEAM_ID) {
    return ['--apple-id', APPLE_ID, '--password', APPLE_APP_PASSWORD, '--team-id', APPLE_TEAM_ID];
  }

  throw new Error(
    'Notarizing needs --notary-profile / APPLE_NOTARY_PROFILE, or APPLE_ID, APPLE_APP_PASSWORD and APPLE_TEAM_ID.',
  );
};
