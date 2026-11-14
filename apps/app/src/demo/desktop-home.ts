import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

export const DEMO_MARKER = '.visor-demo';

// The demo marks its throwaway home so a desktop app launched with that HOME attaches to the
// demo instead of the owner's profile. Without the marker the desktop app ignores HOME.
export const demoHome = async (home = process.env.HOME) => {
  if (!home) return;

  const marker = await lstat(join(home, DEMO_MARKER)).catch(() => undefined);

  return marker?.isFile() && marker.uid === process.getuid?.() ? home : undefined;
};
