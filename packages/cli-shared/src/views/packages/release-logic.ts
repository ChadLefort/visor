import type { GitHubRelease } from '@visor/cli-shared/features/packages/api';

export type ReleaseViewerKeyAction = 'continue' | 'open' | 'back' | null;

const releaseViewerKeyActions: Record<string, Exclude<ReleaseViewerKeyAction, null>> = {
  l: 'continue',
  return: 'continue',
  o: 'open',
  h: 'back',
  q: 'back',
  escape: 'back',
};

export const getReleaseViewerKeyAction = (key: string): ReleaseViewerKeyAction =>
  releaseViewerKeyActions[key] ?? null;

export const buildReleaseMarkdown = (releases: GitHubRelease[]) => {
  if (releases.length === 0) return 'No GitHub releases found.';

  return releases
    .map((release) => {
      const date = new Date(release.publishedAt).toLocaleDateString();
      const header = `## ${release.name}  (${date})`;
      const body = release.body?.trim() || '*(no release notes)*';

      return `${header}\n\n${body}`;
    })
    .join('\n\n---\n\n');
};
