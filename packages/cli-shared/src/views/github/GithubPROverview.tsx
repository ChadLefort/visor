import { type ScrollBoxRenderable, TextAttributes } from '@opentui/core';
import { usePane } from '@visor/cli-shared/app/pane';
import { Header } from '@visor/cli-shared/components/Header';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { SectionRule } from '@visor/cli-shared/components/SectionRule';
import type { GithubPullPage } from '@visor/cli-shared/features/github/api';
import { GithubDiffStats } from '@visor/cli-shared/features/github/GithubDiffStats';
import {
  githubCheckToItem,
  githubMergeColor,
  githubReviewColor,
  passedChecks,
} from '@visor/cli-shared/features/github/presenters';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useMarkdownSyntaxStyle } from '@visor/cli-shared/theme/markdown';
import { replaceGithubEmojis } from '@visor/cli-shared/utils/github-emoji';
import { stripHtml } from '@visor/cli-shared/utils/strip-html';
import { handleScrollAction } from '@visor/cli-shared/utils/vim-scroll/scroll';
import { useRef } from 'react';

// The title and the key line, with a blank row beside each.
const VIEW_CHROME = 4;
const MIN_VISIBLE = 10;

type OverviewScrollAction = 'step-down' | 'step-up' | 'half-up' | 'start' | 'end';

const overviewScrollActions: Record<string, OverviewScrollAction> = {
  j: 'step-down',
  down: 'step-down',
  k: 'step-up',
  up: 'step-up',
  u: 'half-up',
  g: 'start',
  'shift+g': 'end',
};

const getOverviewScrollAction = (name: string, shift: boolean) =>
  overviewScrollActions[shift ? `shift+${name}` : name];

const useGithubPROverviewScroll = () => {
  const scrollboxRef = useRef<ScrollBoxRenderable>(null);
  const viewportHeight = Math.max(MIN_VISIBLE, usePane().height - VIEW_CHROME);

  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    const action = getOverviewScrollAction(event.name, event.shift);

    handleScrollAction(scrollboxRef.current, action, viewportHeight, event.shift);
  });

  return { scrollboxRef, viewportHeight };
};

const GithubPRBody = ({ body }: { body: string }) => {
  const syntaxStyle = useMarkdownSyntaxStyle();

  return (
    <box flexDirection="column" paddingLeft={2}>
      <markdown
        content={replaceGithubEmojis(stripHtml(body)).trim()}
        syntaxStyle={syntaxStyle}
        conceal={true}
      />
    </box>
  );
};

const buildGithubPROverviewHints = (hasChecks: boolean) => [
  ...(hasChecks ? [{ key: 'c', label: 'Checks' }] : []),
  { key: 'j/k', label: 'Scroll' },
  { key: 'J/K', label: 'Fast' },
  { key: 'u', label: 'Half-up' },
  { key: 'g/G', label: 'Top/Bottom' },
  { key: 'C', label: 'Comments' },
  { key: 'd', label: 'Diff' },
  { key: 'o', label: 'Open' },
  { key: 'a', label: 'Approve' },
  { key: 'r', label: 'Refresh' },
  { key: 'h', label: 'Back' },
];

export const GithubPROverview = ({ pr }: { pr: GithubPullPage }) => {
  const hex = useHex();

  const { pull } = pr;
  const checkItems = pr.checks.map((check) => githubCheckToItem(hex, check));
  const { scrollboxRef, viewportHeight } = useGithubPROverviewScroll();

  return (
    <box flexDirection="column" flexGrow={1} gap={1}>
      <Header icon={icons.github} title={`#${pull.number}: ${pull.title}`} />

      <box height={viewportHeight} flexShrink={0}>
        <scrollbox ref={scrollboxRef} height="100%" scrollY={true}>
          <box flexDirection="column" gap={1}>
            <box flexDirection="column" paddingLeft={2}>
              <text fg={githubMergeColor(hex, pull.mergeable)} attributes={TextAttributes.BOLD}>
                Merge: {pull.mergeable}
              </text>
              <text fg={githubReviewColor(hex, pull.review)} attributes={TextAttributes.BOLD}>
                Review: {pull.review}
              </text>
              <text fg={hex.muted}>Draft: {pull.draft ? 'Yes' : 'No'}</text>
              <GithubDiffStats
                additions={pull.additions}
                deletions={pull.deletions}
                changedFiles={pr.changedFiles}
              />
              <text fg={hex.muted} attributes={TextAttributes.ITALIC}>
                {pull.branch}
              </text>
            </box>

            {pr.body ? <SectionRule /> : null}
            {pr.body ? <GithubPRBody body={pr.body} /> : null}

            <SectionRule />
            <box paddingLeft={2}>
              <text fg={hex.blue} attributes={TextAttributes.BOLD}>
                Checks ({passedChecks(pr.checks)} passed)
              </text>
            </box>

            <SectionRule />
            <box paddingLeft={2}>
              <text fg={hex.blue} attributes={TextAttributes.BOLD}>
                Comments ({pr.comments.length})<span fg={hex.muted}> (press C to view)</span>
              </text>
            </box>
          </box>
        </scrollbox>
      </box>

      <KeyHint hints={buildGithubPROverviewHints(checkItems.length > 0)} />
    </box>
  );
};
