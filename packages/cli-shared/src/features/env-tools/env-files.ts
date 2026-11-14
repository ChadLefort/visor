import { existsSync } from 'node:fs';
import { join } from 'node:path';

type EnvFileCheck = {
  label: string;
  path: string;
  exists: boolean;
};

export type EnvCheckGroup = {
  name: string;
  files: EnvFileCheck[];
};

export const checkEnvFile = (dir: string, name: string): EnvFileCheck => {
  const path = join(dir, name);

  return { label: name, path, exists: existsSync(path) };
};

export const rootEnvFiles = (root: string): EnvCheckGroup[] => [
  { name: 'root', files: [checkEnvFile(root, '.env'), checkEnvFile(root, '.env.local')] },
];
