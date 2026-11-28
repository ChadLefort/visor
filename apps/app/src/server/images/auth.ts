import type { Provider } from '@earendil-works/pi-ai';
import { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { IMAGE_LOGIN } from '@visor/shared/setup';

import { memoPromise } from '~/server/cache/promises';

import { imageLogin } from './login';
import { accountIdOf, CLIENT_ID, requestTokens, SIGN_IN } from './tokens';

const LEGACY_LOGIN = 'openai-codex';
const NAME = 'ChatGPT images';

/** The sign-ins that can make images, the newest first. Visor's regular OpenAI login can't. */
export const IMAGE_LOGINS = [IMAGE_LOGIN, LEGACY_LOGIN];

const unavailable = () => {
  throw new Error('This provider only holds the image sign-in.');
};

// Only for its sign-in: it has no models, so it never reaches the model pickers.
export const imageProvider: Provider = {
  id: IMAGE_LOGIN,
  name: NAME,
  auth: {
    oauth: {
      name: NAME,
      loginLabel: 'Image generation',
      isSubscription: true,
      login: (interaction) => imageLogin(interaction),
      refresh: (credential, signal) =>
        requestTokens(
          new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: CLIENT_ID,
            refresh_token: String(credential.refresh),
          }),
          signal,
        ),
      toAuth: (credential) => Promise.resolve({ apiKey: credential.access }),
    },
  },
  getModels: () => [],
  stream: unavailable,
  streamSimple: unavailable,
};

const imageRuntime = memoPromise(() =>
  ModelRuntime.create({ allowModelNetwork: false, refreshOnCreate: false }).then((created) => {
    created.registerNativeProvider(imageProvider);

    return created;
  }),
);

export type ImageAuth = { token: string; accountId: string };

/** The owner's image sign-in. A failure never falls through to another account or to an API key. */
export const readImageAuth = async (): Promise<ImageAuth> => {
  const models = await imageRuntime();

  for (const provider of IMAGE_LOGINS) {
    const result = await models.getAuth(provider).catch(() => {
      throw new Error(`The image sign-in couldn't be read. ${SIGN_IN}`);
    });

    const token = result?.auth.apiKey;

    if (token) return { token, accountId: accountIdOf(token) };
  }

  throw new Error(`No image sign-in on this machine. ${SIGN_IN}`);
};
