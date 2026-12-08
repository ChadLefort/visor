// oxlint-disable-next-line visor/comments -- how git's porcelain output reads
/**
 * Git lists the checkout's own worktree first. Detached and bare entries have no branch line, and a
 * prunable entry's directory is gone.
 */
export const parseWorktreeList = (porcelain: string) =>
  porcelain.split('\n\n').flatMap((entry) => {
    const path = /^worktree (.+)$/m.exec(entry)?.[1];
    const branch = /^branch refs\/heads\/(.+)$/m.exec(entry)?.[1];

    return path ? [{ path, branch, prunable: /^prunable/m.test(entry) }] : [];
  });
