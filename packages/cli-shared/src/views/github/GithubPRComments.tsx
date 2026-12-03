import { AsyncMarkdownCommentsView } from '@visor/cli-shared/components/AsyncMarkdownCommentsView';
import { fetchPRDetail } from '@visor/cli-shared/features/github/api';
import { replaceGithubEmojis } from '@visor/cli-shared/features/github/github-emoji';
import { relativeTime } from '@visor/cli-shared/features/github/relative-time';
import { stripHtml } from '@visor/cli-shared/features/github/strip-html';
import { icons } from '@visor/cli-shared/theme/icons';

type GithubPRCommentsProps = {
  repo: string;
  prNumber: number;
  onBack: () => void;
};

export const GithubPRComments = ({ repo, prNumber, onBack }: GithubPRCommentsProps) => (
  <AsyncMarkdownCommentsView
    fetcher={() => fetchPRDetail(prNumber, repo)}
    queryKey={['github-pr', repo, prNumber]}
    loadingLabel={`Loading comments for PR #${prNumber}...`}
    errorHint={`Could not load comments for PR #${prNumber}`}
    icon={icons.github}
    onBack={onBack}
    getTitle={(pr) => `#${pr.pull.number} Comments (${pr.comments.length})`}
    getComments={(pr) =>
      pr.comments.map((comment) => ({
        key: `${comment.author}-${comment.createdAt}-${comment.body.length}`,
        author: comment.author,
        createdAt: relativeTime(comment.createdAt),
        body: replaceGithubEmojis(stripHtml(comment.body)),
      }))
    }
  />
);
