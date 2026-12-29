import { rm } from 'node:fs/promises';

import { installBackendPayload } from './backend-payload';
import { stagePayload } from './build-artifact';

export const attachBackendPayload = async (app: string, existing?: string) => {
  if (existing) {
    await installBackendPayload(existing, app);

    return;
  }

  const { artifact, payload } = await stagePayload();

  try {
    await installBackendPayload(payload, app);
  } finally {
    await rm(artifact, { recursive: true, force: true });
  }
};
