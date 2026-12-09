import { relative } from 'node:path';

import { parseLsofPaths } from '../match';
import { sanitizeSessionId } from '../normalize';

const MASKED_LSOF_NAME = 'nno more information';
const CONVERSATION_DB_FILE = /^([^.].*)\.db(?:-(?:wal|shm))?$/;

const onlyId = (ids: ReadonlySet<string>) => (ids.size === 1 ? [...ids][0] : undefined);

const addValidId = (ids: Set<string>, raw: string) => {
  if (raw.startsWith('.')) return;

  const id = sanitizeSessionId(raw);

  if (id) ids.add(id);
};

const recordOpenPath = (
  canonicalDir: string,
  filePath: string,
  presenceIds: Set<string>,
  conversationIds: Set<string>,
  brainIds: Set<string>,
) => {
  const parts = relative(canonicalDir, filePath).split('/');
  const [bucket, name] = parts;

  if (!name) return;

  if (bucket === 'presence' && parts.length === 2 && name.endsWith('.lock')) {
    addValidId(presenceIds, name.slice(0, -'.lock'.length));
  } else if (bucket === 'conversations' && parts.length === 2) {
    const match = CONVERSATION_DB_FILE.exec(name);

    if (match?.[1]) addValidId(conversationIds, match[1]);
  } else if (bucket === 'brain') {
    addValidId(brainIds, name);
  }
};

export const parseAntigravityOpenFiles = (
  output: string,
  canonicalDir: string,
): string | null | undefined => {
  const paths = parseLsofPaths(output, canonicalDir);
  const presenceIds = new Set<string>();
  const conversationIds = new Set<string>();
  const brainIds = new Set<string>();

  for (const filePath of paths) {
    recordOpenPath(canonicalDir, filePath, presenceIds, conversationIds, brainIds);
  }

  if (presenceIds.size > 0) return onlyId(presenceIds);

  if (conversationIds.size > 0) return onlyId(conversationIds);

  if (brainIds.size > 0) return onlyId(brainIds);

  if (paths.length === 0) return undefined;

  const sawMasked = output.split('\n').some((line) => line.trim() === MASKED_LSOF_NAME);

  return sawMasked ? undefined : null;
};
