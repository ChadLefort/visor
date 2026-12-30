import { randomBytes } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import type { PiFork } from '@visor/shared/chats/pi-handoff';
import { contains } from '@visor/shared/profile/paths.node';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import * as z from 'zod';

import { buildPiForkJsonl, PI_FORK_MAX_BYTES, sha256 } from './context';
import type { PiForkSource } from './context';

const assertPrivatePiPath = async (path: string, directory: boolean, maxBytes?: number) => {
  const stat = await lstat(path);

  if (
    (directory ? !stat.isDirectory() : !stat.isFile()) ||
    (stat.mode & 0o077) !== 0 ||
    (process.getuid && stat.uid !== process.getuid()) ||
    (!directory && stat.nlink !== 1) ||
    (maxBytes !== undefined && stat.size > maxBytes)
  ) {
    throw new Error('Pi fork storage must be private, owned, bounded, and not linked.');
  }
};

const HashSchema = z.string().regex(/^[a-f0-9]{64}$/);

const ManifestSchema = z.object({ id: HashSchema, ownerScope: HashSchema, sha256: HashSchema });

export const assertPiStorageOutside = async (root: string, forbiddenRoots: readonly string[]) => {
  for (const forbidden of forbiddenRoots) {
    const canonical = await realpath(forbidden);

    if (contains(canonical, root)) {
      throw new Error('Pi fork storage must be outside checkouts and application bundles.');
    }
  }
};

const scope = (ownerId: string, ticketKey: string) => sha256(JSON.stringify([ownerId, ticketKey]));

const directory = (root: string, id: string) => {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid Pi fork identity.');

  return join(root, id);
};

const readFork = async (root: string, ownerId: string, ticketKey: string, id: string) => {
  await assertPrivatePiPath(root, true);

  const path = directory(root, id);

  await assertPrivatePiPath(path, true);

  const manifestPath = join(path, 'manifest.json');

  await assertPrivatePiPath(manifestPath, false, 8192);

  const manifest = ManifestSchema.safeParse(await Bun.file(manifestPath).json()).data;

  if (!manifest || manifest.ownerScope !== scope(ownerId, ticketKey) || manifest.id !== id) {
    throw new Error('Pi fork does not belong to this owner and ticket.');
  }

  const sessionPath = join(path, 'session.jsonl');

  await assertPrivatePiPath(sessionPath, false, PI_FORK_MAX_BYTES);

  const jsonl = await readFile(sessionPath, 'utf8');

  if (sha256(jsonl) !== manifest.sha256) {
    throw new Error('Pi fork artifact integrity could not be verified.');
  }

  return jsonl;
};

const createFork = async (
  root: string,
  ownerId: string,
  ticketKey: string,
  source: PiForkSource,
): Promise<PiFork> => {
  await assertPrivatePiPath(root, true);

  const id = randomBytes(32).toString('hex');
  const path = directory(root, id);
  const cwd = join(path, 'context');
  const resumePath = join(path, 'resume.jsonl');
  const createdAt = new Date().toISOString();
  const artifact = buildPiForkJsonl({ ...source, cwd }, { id, ticketKey, createdAt });
  const manifest = { id, ownerScope: scope(ownerId, ticketKey), sha256: artifact.sha256 };
  const ownerOnly = { mode: 0o600, flag: 'wx' };

  await mkdir(path, { mode: 0o700 });
  await mkdir(cwd, { mode: 0o700 });
  await writeFile(join(path, 'session.jsonl'), artifact.jsonl, ownerOnly);
  await writeFile(resumePath, artifact.jsonl, ownerOnly);
  await writeFile(join(path, 'manifest.json'), JSON.stringify(manifest), ownerOnly);

  return {
    id,
    messageCount: source.messages.length,
    command: `cd ${singleQuote(cwd)} && pi --session ${singleQuote(resumePath)}`,
  };
};

export const openPiForkArtifacts = async (input: {
  root: string;
  forbiddenRoots: readonly string[];
}) => {
  if (!isAbsolute(input.root)) {
    throw new Error('Pi fork storage requires an absolute private path.');
  }

  if (!input.forbiddenRoots.length) {
    throw new Error('Name the roots Pi fork storage has to stay outside before exporting.');
  }

  await mkdir(input.root, { recursive: true, mode: 0o700 });
  await assertPrivatePiPath(input.root, true);

  const root = await realpath(input.root);

  await assertPiStorageOutside(root, input.forbiddenRoots);

  return {
    root,
    create: (ownerId: string, ticketKey: string, source: PiForkSource) =>
      createFork(root, ownerId, ticketKey, source),
    read: (ownerId: string, ticketKey: string, id: string) =>
      readFork(root, ownerId, ticketKey, id),
  };
};
