import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Visor's own folder under a config or cache home, which the app and every visor build share. */
export const sharedDirectory = (home: string) => join(home, 'visor');

const configHome = () => process.env.XDG_CONFIG_HOME || join(homedir(), '.config');

/** Each visor build keeps its config, history and saved commands in a folder named after it. */
const stateDir = (cli: string) => join(sharedDirectory(configHome()), cli);

export const statePath = (cli: string, file: string) => join(stateDir(cli), file);

/** State every build shares, for what is machine-wide rather than one build's, like reserved ports. */
export const sharedStatePath = (file: string) => join(sharedDirectory(configHome()), file);

export const readState = (cli: string, file: string): string | null => {
  try {
    return readFileSync(statePath(cli, file), 'utf-8');
  } catch {
    // Missing or unreadable optional CLI state uses the caller's default.

    return null;
  }
};

export const writeState = (cli: string, file: string, contents: string, mode?: number) => {
  mkdirSync(stateDir(cli), { recursive: true });
  writeFileSync(
    statePath(cli, file),
    contents,
    mode === undefined ? 'utf-8' : { encoding: 'utf-8', mode },
  );
};
