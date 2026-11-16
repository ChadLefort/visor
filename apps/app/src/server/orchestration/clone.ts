import { mkdir, rm } from 'node:fs/promises';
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
// A real name ends in letters, so an address like 127.0.0.1 or 169.254.169.254 never passes.
const TOP_LEVEL = /\.(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
const PART = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

/**
 * The address a repository identity names, like `github.com/owner/name`, or nothing when any part
 * isn't one Visor clones: no port, userinfo, scheme, local path or numeric address, and no part
 * starting with a dot or a hyphen. Only a host and an owner and name, or a group path a little deeper, pass.
 */
export const repositoryAddress = (identity: string): RepositoryAddress | undefined => {
  const [host, ...path] = identity.split('/');

  if (!host || !HOST.test(host) || !TOP_LEVEL.test(host) || path.length < 2 || path.length > 4)
    return undefined;

  return path.every((part) => PART.test(part) && !part.endsWith('.git'))
    ? { host, path }
    : undefined;
};

// Git's own words stay here: they can name hosts and paths the caller has no business seeing.
const ran = async (command: string[], env: Record<string, string>) => {
  const { code } = await capture(command, { env, timeout: 15 * 60_000, stderr: 'ignore' });

  if (code !== 0) throw new WorkflowControlError('unavailable', "Git couldn't clone it.");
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
// Made here and now, so it is never one that was already there, whatever case the disk ignores.
const freshFolder = async (root: string, name: string) => {
  for (let count = 1; count <= 100; count++) {
    const candidate = join(root, count === 1 ? name : `${name}-${count}`);

    const made = await mkdir(candidate).then(
      () => true,
      (error: unknown) => {
        if (error instanceof Error && 'code' in error && error.code === 'EEXIST') return false;

        throw error;
      },
    );

    if (made) return candidate;
  }

  throw refuse(`The clone folder has no room for another ${name}.`);
};

type CloneInto = {
  identity: string;
  cloneFolder: string;
  rules: FolderRules;
  clone: CloneRepository;
  addProject: (path: string) => Promise<unknown>;
};

const refuse = (message: string) => new WorkflowControlError('invalid-request', message);

// Clones a repository into a new folder in the owner's clone folder, which has to pass the rules
// a project folder does, checks the clone is the repository asked for, and adds it as a project.
// Anything that fails removes only the folder this call made.
const cloneInto = async ({ identity, cloneFolder, rules, clone, addProject }: CloneInto) => {
  const address = repositoryAddress(identity);

  if (!address) throw refuse(`${identity} isn't an address Visor clones.`);

  const root = await checkOwnerFolder(cloneFolder, rules);

  await mkdir(root, { recursive: true });

  const folder = await freshFolder(root, address.path.at(-1) ?? 'repository');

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

/**
 * Clones repositories for runs, one clone of a repository at a time: a second run that needs the
 * same one while it clones waits for that clone, so two parts never clone it twice.
 */
export const createCloner = () => {
  const running = new Map<string, Promise<string>>();

  return (options: CloneInto) => {
    const current = running.get(options.identity);

    if (current) return current;

    const cloning = cloneInto(options).finally(() => running.delete(options.identity));

    running.set(options.identity, cloning);

    return cloning;
  };
};
