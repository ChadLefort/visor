import type { GitStatus } from '@visor/shared/git/git';

export const remoteOfRef = (remotes: readonly string[], name: string) =>
  remotes.find((remote) => name.startsWith(`${remote}/`));

export const defaultRemote = (remotes: readonly string[]) =>
  remotes.includes('origin') ? 'origin' : remotes[0];

export const branchRemote = (status: Pick<GitStatus, 'upstream' | 'remotes'>) =>
  (status.upstream
    ? (remoteOfRef(status.remotes, status.upstream.name) ?? status.upstream.name.split('/')[0])
    : undefined) ?? defaultRemote(status.remotes);
