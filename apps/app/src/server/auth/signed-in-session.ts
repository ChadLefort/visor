import type { ProfileAuthentication } from './service';

export const photoVersion = async (auth: Pick<ProfileAuthentication, 'photo'>) => {
  const version = await auth.photo.version();

  return version === undefined ? {} : { photoVersion: version };
};

export const signedInSession = async (auth: ProfileAuthentication) => ({
  authenticated: true,
  requiresAuth: true,
  owner: auth.owner,
  ...(await photoVersion(auth)),
});
