import { join } from 'node:path';

import { defaultWorktreeDirectory } from '@visor/shared/projects/projects';

import { homeDirectory } from './home';

export const vmFolder = (env: NodeJS.ProcessEnv = process.env) => env.VISOR_VM_FOLDER || undefined;

export const vmHere = (env: NodeJS.ProcessEnv = process.env) =>
  vmFolder(env) ? { copy: env.VISOR_VM_COPY === '1' } : undefined;

export const COPY_WORKTREES = '.worktrees';

// oxlint-disable-next-line visor/comments -- devvm rm looks for unsaved work only inside a VM's own copy, so a project's worktrees go inside it there
export const worktreesOf = (project: string, env: NodeJS.ProcessEnv = process.env) =>
  vmHere(env)?.copy ? join(project, COPY_WORKTREES) : defaultWorktreeDirectory(project);

export const givenSkillsRoots = (env: NodeJS.ProcessEnv = process.env) =>
  vmFolder(env) ? [join(homeDirectory(env), '.visor-vm', 'skills')] : [];
