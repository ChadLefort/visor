import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

export const DEMO_MARKER = '.visor-demo';

export const demoHome = async (home = process.env.HOME) => {
  if (!home) return;

  const marker = await lstat(join(home, DEMO_MARKER)).catch(() => undefined);

  return marker?.isFile() && marker.uid === process.getuid?.() ? home : undefined;
};
