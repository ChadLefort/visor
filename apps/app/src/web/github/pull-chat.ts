import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { GithubHotSpot, GithubPullDetail, GithubPullReview } from '@visor/shared/github';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/messages';
import { toast } from '@visor/ui/toast';

import { useDashboard } from '@/web/data/dashboard';
import { useLinkedConversations } from '@/web/panels/LinkedItems';
import { openSideChat, startSideChat } from '@/web/side-chats/side-chat';

import { pullFolder } from './pull-send';
import { readPullReview } from './queries';

type PullChatDetail = Pick<GithubPullDetail, 'pull' | 'body'>;

type Pull = PullChatDetail['pull'];

const DESCRIPTION_LIMIT = 3000;

/** How a guided review's chat is titled, which is how the button finds it again. */
const GUIDED_REVIEW = 'Guided review of';

const diffHref = ({ repository, number }: Pick<Pull, 'repository' | 'number'>, path: string) =>
  `/github/${repository}/pull/${number}?tab=files&file=${encodeURIComponent(path)}`;

const hotSpotLine = (pull: Pull, spot: GithubHotSpot, index: number) =>
  `${index + 1}. ${spot.path} (+${spot.additions} -${spot.deletions}${spot.reasons.map((reason) => `; ${reason}`).join('')}): ${diffHref(pull, spot.path)}`;

const GUIDE = [
  'Answer the first message with a guided review: the hot spots worth a human look, most important first.',
  'For each, link its file and lines as above, say in a sentence or two what changed and what to check.',
  'Skip what an agent can scan, like renames and mechanical edits, or list them together at the end. Keep it short.',
].join(' ');

/**
 * What Visor reads about the pull request with a chat's first message, which the page doesn't show:
 * the pull request, its riskiest files linked into its diff, and as much diff as fits.
 */
const pullChatContext = (
  { pull, body }: PullChatDetail,
  review: GithubPullReview,
  guided: boolean,
) => {
  const description = body.trim();

  return [
    `This chat is about pull request #${pull.number} "${pull.title}" in ${pull.repository} (${pull.url}) by ${pull.author}, merging ${pull.branch} into ${pull.base}, +${pull.additions} -${pull.deletions}. Read more with \`gh pr view ${pull.number} --repo ${pull.repository}\` and \`gh pr diff\`. Don't comment, review or push on GitHub unless the owner asks.`,
    description
      ? `Its description:\n\n${description.length > DESCRIPTION_LIMIT ? `${description.slice(0, DESCRIPTION_LIMIT)}…` : description}`
      : '',
    review.hotSpots.length
      ? `Changed files worth a human look, riskiest first (migrations, schema and public API, then churn, then size). Each opens in the owner's diff view; link a spot as a Markdown link to that address with \`&line=N\` added for the line in the new file, like [path:12-20](address&line=12).\n\n${review.hotSpots.map((spot, index) => hotSpotLine(pull, spot, index)).join('\n')}`
      : '',
    guided ? GUIDE : '',
    `The diff${review.truncated ? `, cut short; read the rest with gh pr diff` : ''}:\n\n\`\`\`diff\n${review.patch}\n\`\`\``,
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, MAX_MESSAGE_LENGTH);
};

const firstMessage = (pull: Pull, guided: boolean) =>
  guided
    ? `${GUIDED_REVIEW} #${pull.number} ${pull.title}\n\nWalk me through the hot spots worth a look, most important first.`
    : `About #${pull.number} ${pull.title}\n\nGive me a short overview to start.`;

/**
 * A side chat about the pull request: the latest linked conversation, or a new chat with the pull
 * request as its background. A guided review opens its own chat again rather than starting another.
 */
export const usePullChat = (detail: PullChatDetail | undefined) => {
  const client = useQueryClient();
  const dashboard = useDashboard().data;
  const pull = detail?.pull;

  // Archived ones count too, so a guided review that was archived opens again, not a new one.
  const linked = useLinkedConversations(
    dashboard,
    pull && { kind: 'pull', url: pull.url, repository: pull.repository },
  );

  const latest = linked.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const guide = linked.find(({ summary }) => summary.startsWith(GUIDED_REVIEW));

  const start = useMutation({
    retry: false,
    mutationFn: async ({ guided, detail }: { guided: boolean; detail: PullChatDetail }) => {
      const review = await readPullReview(detail.pull.repository, detail.pull.number);

      return startSideChat(client, {
        content: firstMessage(detail.pull, guided),
        images: [],
        mode: 'folder',
        ...pullFolder(dashboard, detail.pull),
        links: { pullRequest: detail.pull.url },
        context: pullChatContext(detail, review, guided),
      });
    },
    // No Try again: starting is work, and the button is still there for another go.
    onError: (error, { guided }) =>
      toast.error(guided ? "Couldn't start the guided review" : "Couldn't start a chat", { error }),
  });

  const open = (guided: boolean) => {
    const existing = guided ? guide : latest;

    if (existing) openSideChat(existing.key);
    else if (detail) start.mutate({ guided, detail });
  };

  return {
    chat: () => open(false),
    guide: () => open(true),
    pending: start.isPending,
  };
};

export type PullChat = ReturnType<typeof usePullChat>;
