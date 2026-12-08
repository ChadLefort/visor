import { defineMiddleware } from 'hono/handler';

import type { PublicEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';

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

export const signedInOwner = (auth: Pick<ProfileAuthentication, 'session'>, message: string) =>
  defineMiddleware<PublicEnv>(async (c, next) => {
    if (!(await auth.session(c.req.raw.headers, c.req.raw.signal))) {
      return json(401, { error: message });
    }

    await next();
  });
