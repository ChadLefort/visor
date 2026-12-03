import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import {
  PiForkInputSchema,
  PiForkRejectionSchema,
  PiForkSchema,
} from '@visor/shared/chats/pi-handoff';
import type {
  PiFork,
  PiForkCommand,
  PiForkInput,
  PiForkRejection,
} from '@visor/shared/chats/pi-handoff';
import { isMissing } from '@visor/shared/fs-errors';
import { contains } from '@visor/shared/profile/paths.node';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import * as z from 'zod';

import { buildPiForkJsonl, PI_FORK_MAX_BYTES, sha256 } from './context';
import type { PiForkSource } from './context';

export class PiForkRejected extends Error {
  constructor(readonly rejection: PiForkRejection) {
    super('The main conversation changed. Refresh the checkpoint before forking.');
    this.name = 'PiForkRejected';
  }
}

const missing = async (path: string) => {
  try {
    await lstat(path);
  } catch (error) {
    if (isMissing(error)) return;

    throw error;
  }

  throw new Error('A known rejection cannot coexist with a partial or completed session artifact.');
};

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

const ManifestSchema = z.object({
  fork: PiForkSchema,
  ownerScope: HashSchema,
  payloadHash: HashSchema,
  cwd: z.string().refine(isAbsolute),
});

const StoredRejectionSchema = z.object({
  ownerScope: z.unknown(),
  payloadHash: z.unknown(),
  rejection: PiForkRejectionSchema,
});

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

  const parsed = ManifestSchema.safeParse(await Bun.file(manifestPath).json());
  const manifest = parsed.success ? parsed.data : undefined;

  if (
    !manifest ||
    manifest.ownerScope !== scope(ownerId, ticketKey) ||
    manifest.fork.id !== id ||
    manifest.fork.ticketKey !== ticketKey ||
    manifest.cwd !== join(path, 'context')
  ) {
    throw new Error('Pi fork does not belong to this owner and ticket.');
  }

  await assertPrivatePiPath(manifest.cwd, true);

  const sessionPath = join(path, 'session.jsonl');

  await assertPrivatePiPath(sessionPath, false, PI_FORK_MAX_BYTES);

  const jsonl = await readFile(sessionPath, 'utf8');

  if (sha256(jsonl) !== manifest.fork.sha256 || Buffer.byteLength(jsonl) !== manifest.fork.bytes) {
    throw new Error('Pi fork artifact integrity could not be verified.');
  }

  return { ...manifest, sessionPath, jsonl };
};

const readRejection = async (root: string, ownerScope: string, payloadHash: string, id: string) => {
  const path = directory(root, id);

  await assertPrivatePiPath(path, true);

  const rejectionPath = join(path, 'rejection.json');

  try {
    await assertPrivatePiPath(rejectionPath, false, 8192);
  } catch (error) {
    if (isMissing(error)) return undefined;

    throw error;
  }

  const parsed = StoredRejectionSchema.safeParse(await Bun.file(rejectionPath).json());
  const value = parsed.success ? parsed.data : undefined;

  if (!value || value.ownerScope !== ownerScope || value.payloadHash !== payloadHash) {
    throw new Error('This request ID has a different payload or an unverifiable rejection.');
  }

  await missing(join(path, 'session.jsonl'));
  await missing(join(path, 'manifest.json'));
  await missing(join(path, 'resume.jsonl'));
  await missing(join(path, 'context'));

  return value.rejection;
};

type Attempt = {
  root: string;
  ownerId: string;
  ticketKey: string;
  ownerScope: string;
  payloadHash: string;
  id: string;
  path: string;
};

const existingFork = async (attempt: Attempt, error: unknown) => {
  const { root, ownerId, ticketKey, ownerScope, payloadHash, id } = attempt;
  const rejection = await readRejection(root, ownerScope, payloadHash, id);

  if (rejection) throw new PiForkRejected(rejection);

  let existing;

  try {
    existing = await readFork(root, ownerId, ticketKey, id);
  } catch {
    throw new Error('This fork request is incomplete or uncertain. It will not be replayed.');
  }

  if (existing.payloadHash !== payloadHash) {
    throw new Error('This request ID was already used for a different checkpoint.', {
      cause: error,
    });
  }

  return existing.fork;
};

const rejectStale = async (attempt: Attempt, request: PiForkInput): Promise<never> => {
  const { root, ownerScope, payloadHash, id, path } = attempt;

  const rejection: PiForkRejection = {
    kind: 'rejected',
    code: 'STALE_CHECKPOINT',
    requestId: request.requestId,
    checkpointId: request.checkpointId,
  };

  await writeFile(
    join(path, 'rejection.json'),
    JSON.stringify({ ownerScope, payloadHash, rejection }),
    { mode: 0o600, flag: 'wx' },
  );

  const persisted = await readRejection(root, ownerScope, payloadHash, id);

  if (!persisted) throw new Error('The pre-effect rejection could not be persisted.');

  throw new PiForkRejected(persisted);
};

const writeFork = async (
  attempt: Attempt,
  request: PiForkInput,
  source: PiForkSource,
  now: (() => Date) | undefined,
) => {
  const { root, ownerId, ticketKey, ownerScope, payloadHash, id, path } = attempt;
  const cwd = join(path, 'context');

  await mkdir(cwd, { mode: 0o700 });

  const createdAt = (now?.() ?? new Date()).toISOString();
  const artifact = buildPiForkJsonl({ ...source, cwd }, { id, ticketKey, createdAt });

  const fork: PiFork = {
    id,
    ticketKey,
    checkpointId: request.checkpointId,
    createdAt,
    contextScope: 'main-current-context',
    messageCount: source.messages.length,
    bytes: artifact.bytes,
    sha256: artifact.sha256,
  };

  await writeFile(join(path, 'session.jsonl'), artifact.jsonl, { mode: 0o600, flag: 'wx' });
  await writeFile(join(path, 'resume.jsonl'), artifact.jsonl, { mode: 0o600, flag: 'wx' });
  await writeFile(
    join(path, 'manifest.json'),
    JSON.stringify({ fork, ownerScope, payloadHash, cwd }),
    {
      mode: 0o600,
      flag: 'wx',
    },
  );
  await readFork(root, ownerId, ticketKey, id);

  return fork;
};

const createAttempt = async (
  storage: { root: string; now?: () => Date },
  ownerId: string,
  ticketKey: string,
  request: PiForkInput,
  capture: () => Promise<PiForkSource>,
): Promise<PiFork> => {
  if (!ownerId || !isTaskKey(ticketKey) || !z.validate(PiForkInputSchema, request)) {
    throw new Error('Invalid Pi fork request.');
  }

  const { root } = storage;
  const ownerScope = scope(ownerId, ticketKey);
  const id = sha256(JSON.stringify([ownerScope, request.requestId]));
  const payloadHash = sha256(JSON.stringify([ticketKey, request.checkpointId]));
  const path = directory(root, id);
  const attempt: Attempt = { root, ownerId, ticketKey, ownerScope, payloadHash, id, path };

  await assertPrivatePiPath(root, true);

  try {
    await mkdir(path, { mode: 0o700 });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;

    return existingFork(attempt, error);
  }

  const source = await capture();

  if (source.checkpointId !== request.checkpointId) return rejectStale(attempt, request);

  return writeFork(attempt, request, source, storage.now);
};

type ActiveForks = Map<string, { payload: string; result: Promise<PiFork> }>;

const createOnce = (
  active: ActiveForks,
  storage: { root: string; now?: () => Date },
  ownerId: string,
  ticketKey: string,
  request: PiForkInput,
  capture: () => Promise<PiForkSource>,
): Promise<PiFork> => {
  const key = JSON.stringify([ownerId, ticketKey, request.requestId]);
  const payload = JSON.stringify([request.checkpointId]);
  const previous = active.get(key);

  if (previous) {
    return previous.payload === payload
      ? previous.result
      : Promise.reject(new Error('This request ID was already used for a different checkpoint.'));
  }

  const result = createAttempt(storage, ownerId, ticketKey, request, capture).finally(() =>
    active.delete(key),
  );

  active.set(key, { payload, result });

  return result;
};

const forkCommand = async (
  root: string,
  ownerId: string,
  ticketKey: string,
  id: string,
): Promise<PiForkCommand> => {
  const artifact = await readFork(root, ownerId, ticketKey, id);
  const sessionPath = join(directory(root, id), 'resume.jsonl');

  await assertPrivatePiPath(sessionPath, false);

  return {
    forkId: id,
    cwd: artifact.cwd,
    contextOnly: true,
    command: `cd ${singleQuote(artifact.cwd)} && pi --session ${singleQuote(sessionPath)}`,
  };
};

export const openPiForkArtifacts = async (input: {
  root: string;
  forbiddenRoots: readonly string[];
  now?: () => Date;
}) => {
  if (!isAbsolute(input.root)) {
    throw new Error('Pi fork storage requires an absolute private path.');
  }

  if (!input.forbiddenRoots.length) {
    throw new Error('Declare the application bundle and ticket checkout roots before exporting.');
  }

  await mkdir(input.root, { recursive: true, mode: 0o700 });
  await assertPrivatePiPath(input.root, true);

  const root = await realpath(input.root);

  await assertPiStorageOutside(root, input.forbiddenRoots);

  const storage = { root, now: input.now };
  const active: ActiveForks = new Map();

  return {
    root,
    create: (
      ownerId: string,
      ticketKey: string,
      request: PiForkInput,
      capture: () => Promise<PiForkSource>,
    ): Promise<PiFork> => createOnce(active, storage, ownerId, ticketKey, request, capture),
    read: (ownerId: string, ticketKey: string, id: string) =>
      readFork(root, ownerId, ticketKey, id),
    command: (ownerId: string, ticketKey: string, id: string) =>
      forkCommand(root, ownerId, ticketKey, id),
    captureCwd: root,
  };
};

export type PiForkArtifacts = Awaited<ReturnType<typeof openPiForkArtifacts>>;
