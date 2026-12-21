import { contains } from '@visor/shared/profile/paths.node';

import type { StoredItem } from '~/server/workflow/documents';

import { canonicalPath } from './access';

type Confined = Pick<StoredItem, 'sandboxed' | 'vm' | 'readOnly'>;

export type FileReach = (path: string, write?: boolean) => string | undefined;

const REVIEW_ONLY = 'A memory review only reads. Report what you found in your reply.';

const REVIEW_READS = 'A memory review reads only its memory and its project checkouts.';

const NO_FILES =
  "This chat runs sandboxed without a VM, so it can't use files. Ask the owner to pick a VM for its cron.";

const within = (roots: readonly string[], path: string) => {
  const real = canonicalPath(path);

  return roots.some((root) => contains(canonicalPath(root), real));
};

const open: FileReach = () => undefined;

export const createConfinement =
  (memory: string) =>
  (item: Confined | undefined): FileReach => {
    if (!item?.sandboxed) {
      return item?.readOnly ? (_path, write) => (write ? REVIEW_ONLY : undefined) : open;
    }

    const { vm, readOnly } = item;

    if (vm) {
      return (path) =>
        within([vm], path) ? undefined : `This chat works only in its VM folder, ${vm}.`;
    }

    if (!readOnly) return () => NO_FILES;

    return (path, write) => {
      if (write) return REVIEW_ONLY;

      return within([memory, ...readOnly], path) ? undefined : REVIEW_READS;
    };
  };

export type Confinement = ReturnType<typeof createConfinement>;
