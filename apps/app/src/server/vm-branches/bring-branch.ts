import type { OwnerGit } from './owner-git';
import type { WrittenBranches } from './written';

type Bring = { key: string; branch: string; commit: string };

export const bringBranch = async (
  git: OwnerGit,
  written: WrittenBranches,
  { key, branch, commit }: Bring,
) => {
  const lower = branch.toLowerCase();

  // oxlint-disable-next-line visor/comments -- a branch is a file in .git/refs, and macOS and Windows ignore case in file names
  const head = (await git.heads()).find(({ name }) => name.toLowerCase() === lower);

  if (head) {
    if (head.name === branch && head.commit === commit) return true;

    const ours = (await written.branchesOf(key)).get(branch)?.includes(head.commit);

    if (head.name !== branch || head.worktree || !ours) return false;
  }

  await written.note(key, branch, commit);

  return git.move(branch, commit, head?.commit);
};
