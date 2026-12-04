import type { Models } from '@earendil-works/pi-ai';
import { IMAGE_LOGIN } from '@visor/shared/setup';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { createDiscoveryCredentials } from '~/server/models/discovery-storage';
import { gateModelTool } from '~/server/models/tool-gate';

type LoginList = Pick<ReturnType<typeof createDiscoveryCredentials>, 'list'>;

export const hasImageLogin = async (store: LoginList = createDiscoveryCredentials()) => {
  try {
    const logins = await store.list();

    return logins.some(({ providerId, type }) => providerId === IMAGE_LOGIN && type === 'oauth');
  } catch {
    // Unreadable credentials must not advertise image generation as available.

    return false;
  }
};

// Sign-ins can change in Pi's terminal app while the backend runs.
export const gateImageTool = (models: Models, signedIn = hasImageLogin): Models =>
  gateModelTool(models, TOOL_NAMES.generate_image, () => signedIn());
