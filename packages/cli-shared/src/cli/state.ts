import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const sharedDirectory = (home: string) => join(home, 'visor');

const configHome = () => process.env.XDG_CONFIG_HOME || join(homedir(), '.config');

const stateDir = (cli: string) => join(sharedDirectory(configHome()), cli);

export const statePath = (cli: string, file: string) => join(stateDir(cli), file);

export const sharedStatePath = (file: string) => join(sharedDirectory(configHome()), file);

export const readState = (cli: string, file: string): string | null => {
  try {
    return readFileSync(statePath(cli, file), 'utf-8');
  } catch {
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
