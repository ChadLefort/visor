import { join } from 'node:path';

import { homeDirectory } from './home';

export const vmFolder = (env: NodeJS.ProcessEnv = process.env) => env.VISOR_VM_FOLDER || undefined;

export const vmHere = (env: NodeJS.ProcessEnv = process.env) =>
  vmFolder(env) ? { copy: env.VISOR_VM_COPY === '1' } : undefined;

export const givenSkillsRoots = (env: NodeJS.ProcessEnv = process.env) =>
  vmFolder(env) ? [join(homeDirectory(env), '.visor-vm', 'skills')] : [];
