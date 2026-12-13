import type { Provider } from '@earendil-works/pi-ai';
import type { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { IMAGE_LOGIN } from '@visor/shared/setup/setup';

import { createPromiseCache } from '~/server/cache/promises';
import { piAgentDir } from '~/server/runtime/home';

import { imageLogin } from './login';
import { accountIdOf, CLIENT_ID, requestTokens, SIGN_IN } from './tokens';

const NAME = 'ChatGPT images';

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

const runtimes = createPromiseCache<string, ModelRuntime>();

// oxlint-disable-next-line visor/comments -- ModelRuntime fixes its AuthStorage path when created
// A runtime reads Pi's directory once, when it's made, so one directory never reads another's sign-in.
const imageRuntime = () =>
  runtimes.read(piAgentDir(), async () => {
    const { ModelRuntime } = await import('@earendil-works/pi-coding-agent');
    const created = await ModelRuntime.create({ allowModelNetwork: false, refreshOnCreate: false });

    created.registerNativeProvider(imageProvider);

    return created;
  });

export type ImageAuth = { token: string; accountId: string };

/** The owner's image sign-in. Visor's regular OpenAI login can't make images, and a failure never falls through to another account or to an API key. */
export const readImageAuth = async (): Promise<ImageAuth> => {
  const models = await imageRuntime();

  const result = await models.getAuth(IMAGE_LOGIN).catch(() => {
    throw new Error(`The image sign-in couldn't be read. ${SIGN_IN}`);
  });

  const token = result?.auth.apiKey;

  if (token) return { token, accountId: accountIdOf(token) };

  throw new Error(`No image sign-in on this machine. ${SIGN_IN}`);
};
