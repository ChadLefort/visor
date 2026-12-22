import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { extractBackendPayload, installBackendPayload } from './backend-payload';
import { stageDesktop } from './build-artifact';

export const attachBackendPayload = async (app: string, existing?: string) => {
  if (existing) {
    await installBackendPayload(existing, app);

    return;
  }

  const payload = await realpath(await mkdtemp(join(tmpdir(), 'visor-native-payload-')));
  const staged = await stageDesktop();

  try {
    await extractBackendPayload(staged.app, payload);
    await installBackendPayload(payload, app);
  } finally {
    await rm(staged.artifact, { recursive: true, force: true });
    await rm(payload, { recursive: true, force: true });
  }
};
