import { type Context, lazyStream, type Models } from '@earendil-works/pi-ai';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';

import { createDiscoveryCredentials } from '@/server/models/discovery-storage';

import { IMAGE_LOGINS } from './auth';

type LoginList = Pick<ReturnType<typeof createDiscoveryCredentials>, 'list'>;

/** Whether this machine has a sign-in that can make images. Visor's regular OpenAI login can't. */
export const hasImageLogin = async (store: LoginList = createDiscoveryCredentials()) => {
  try {
    const logins = await store.list();

    return logins.some(
      ({ providerId, type }) => IMAGE_LOGINS.includes(providerId) && type === 'oauth',
    );
  } catch {
    // Unreadable credentials must not advertise image generation as available.

    return false;
  }
};

// Pi Durable declares tools in the transcript's system messages rather than in the request's list.
const offersImageTool = ({ messages, tools }: Context) =>
  tools?.some(({ name }) => name === TOOL_NAMES.generate_image) ||
  messages.some(
    (message) =>
      message.role === 'system' &&
      message.toolsAdded?.some(({ name }) => name === TOOL_NAMES.generate_image),
  );

const withoutImageTool = (request: Context): Context => ({
  ...request,
  ...(request.tools
    ? { tools: request.tools.filter(({ name }) => name !== TOOL_NAMES.generate_image) }
    : {}),
  messages: request.messages.map((message) =>
    message.role === 'system' && message.toolsAdded
      ? {
          ...message,
          toolsAdded: message.toolsAdded.filter(({ name }) => name !== TOOL_NAMES.generate_image),
        }
      : message,
  ),
});

// Sign-ins can change in Pi's terminal app while the backend runs.
export const gateImageTool = (models: Models, signedIn = hasImageLogin): Models =>
  new Proxy(models, {
    get: (target, property) => {
      if (property !== 'streamSimple') return Reflect.get(target, property);

      const streamSimple: Models['streamSimple'] = (model, request, options) => {
        if (!offersImageTool(request)) return target.streamSimple(model, request, options);

        return lazyStream(model, async () =>
          target.streamSimple(
            model,
            (await signedIn()) ? request : withoutImageTool(request),
            options,
          ),
        );
      };

      return streamSimple;
    },
  });
