import { access, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

// Docker leaves an empty node_modules as its volume's mount point; only one with packages is the host's.
export const hasPackages = async (workspace: string) =>
  (
    await readdir(join(workspace, 'node_modules')).catch(
      () => /* A missing node_modules folder has no installed host packages. */ [],
    )
  ).length > 0;
