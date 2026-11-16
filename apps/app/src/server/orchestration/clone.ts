import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { WorkflowControlError } from '@visor/shared/responses';

import { repositoryIdentity } from '@/server/chats/repository-identity';
import { checkOwnerFolder, type FolderRules } from '@/server/folders/owner-folders';
import { capture } from '@/server/processes/capture';
import { gitEnvironment } from '@/server/processes/git';

/** A repository as its origin remote names it, taken apart: its host, then each part of its path. */
export type RepositoryAddress = { host: string; path: readonly string[] };

/** Clones the repository at the address into a new folder; tests pass one that clones locally. */
export type CloneRepository = (address: RepositoryAddress, folder: string) => Promise<void>;

const HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
const PART = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

/**
 * The address a repository identity names, like `github.com/owner/name`, or nothing when any part
 * isn't one Visor clones: no port, userinfo, scheme or local path, and no part starting with a dot
 * or a hyphen. Only a host and an owner and name, or a group path a little deeper, pass.
 */
export const repositoryAddress = (identity: string): RepositoryAddress | undefined => {
  const [host, ...path] = identity.split('/');

  if (!host || !HOST.test(host) || path.length < 2 || path.length > 4) return undefined;

  return path.every((part) => PART.test(part) && !part.endsWith('.git'))
    ? { host, path }
    : undefined;
};

const ran = async (command: string[], env: Record<string, string>) => {
  const { code, stderr } = await capture(command, { env, timeout: 15 * 60_000, stderr: 'pipe' });

  if (code !== 0) throw new Error(stderr.trim().split('\n').at(-1) || 'The clone failed.');
};

/**
 * GitHub through the owner's own `gh`, with their login and protocol; any other host over HTTPS
 * alone, with no prompt. The address comes only from the identity, never from a caller.
 */
export const cloneRepository: CloneRepository = async ({ host, path }, folder) => {
  // gh clones the way the owner set it up, SSH included.
  if (host === 'github.com' && path.length === 2)
    return ran(['gh', 'repo', 'clone', path.join('/'), folder, '--', '--quiet'], gitEnvironment());

  return ran(['git', 'clone', '--quiet', '--', `https://${host}/${path.join('/')}.git`, folder], {
    ...gitEnvironment(),
    GIT_ALLOW_PROTOCOL: 'https',
    GIT_TERMINAL_PROMPT: '0',
  });
};

// A new folder in the clone folder named for the repository, with a number when the name is taken.
const freshFolder = async (root: string, name: string) => {
  const taken = new Set(await readdir(root).catch(() => []));

  for (let count = 1; ; count++) {
    const candidate = count === 1 ? name : `${name}-${count}`;

    if (!taken.has(candidate)) return join(root, candidate);
  }
};

type CloneInto = {
  identity: string;
  cloneFolder: string;
  rules: FolderRules;
  clone: CloneRepository;
  addProject: (path: string) => Promise<unknown>;
};

const refuse = (message: string) => new WorkflowControlError('invalid-request', message);

/**
 * Clones a repository into a new folder in the owner's clone folder, which has to pass the rules
 * a project folder does, checks the clone is the repository asked for, and adds it as a project.
 * Anything that fails leaves no folder behind.
 */
export const cloneInto = async ({ identity, cloneFolder, rules, clone, addProject }: CloneInto) => {
  const address = repositoryAddress(identity);

  if (!address) throw refuse(`${identity} isn't an address Visor clones.`);

  const root = await checkOwnerFolder(cloneFolder, rules);
  const folder = await freshFolder(root, address.path.at(-1) ?? 'repository');

  await mkdir(root, { recursive: true });

  try {
    await clone(address, folder);

    if ((await repositoryIdentity(folder)) !== identity)
      throw refuse(`The clone in ${folder} isn't ${identity}.`);

    await addProject(folder);

    return folder;
  } catch (error) {
    await rm(folder, { recursive: true, force: true });

    throw error;
  }
};
