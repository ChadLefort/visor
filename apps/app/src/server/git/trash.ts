import { capture } from '@/server/processes/capture';

// The system's own Trash: Finder's on macOS, and the freedesktop trash through GLib's gio on Linux,
// so a discarded file can be put back from there.
const COMMANDS: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ['/usr/bin/trash'],
  linux: ['/usr/bin/gio', 'trash', '--'],
};

/** Moves files, by absolute path, to the Trash; throws with the tool's words when it can't. */
export const moveToTrash = async (paths: readonly string[]) => {
  const command = COMMANDS[process.platform];

  if (!command) throw new Error('This computer has no Trash Visor can move files to.');

  const result = await capture([...command, ...paths], { timeout: 30_000 });

  if (!result.ok)
    throw new Error(`The Trash didn't take them: ${(result.stderr || result.stdout).trim()}`);
};
