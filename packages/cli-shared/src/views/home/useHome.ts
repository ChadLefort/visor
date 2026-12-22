import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { usePane } from '@visor/cli-shared/app/pane';
import type { View } from '@visor/cli-shared/app/view';
import { runSelectMenuAction } from '@visor/cli-shared/components/select-menu-logic';
import { useToast } from '@visor/cli-shared/components/Toast';
import { WORKTREES_KEY } from '@visor/cli-shared/features/worktrees/queries';
import { useMenuNavigation } from '@visor/cli-shared/hooks/useMenuNavigation';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { useListKeys } from '@visor/cli-shared/navigation/list-keys';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';
import { restoreIndex } from '@visor/cli-shared/navigation/navigation-restore';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import { NEEDS_YOU_SHOWN, needsYouItems } from '@visor/shared/needs-you/needs-you';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';

import { useAiUsageQuery } from '../ai-usage/useAiUsageQuery';
import { HOME_KEY, jiraQuery, pullsQuery, worktreesQuery } from './home-data';

// What Home's other rows take beside Needs you's: the headings, a worktree, four usage bars, the
// lines between sections, the key line and a row to spare. With room a blank row sits on each side
// of the lines and between the bars; a small terminal drops them, and Needs you gets the rest.
const OTHER_ROWS = 13;
const ROOMY_ROWS = 7;
const ROOMY_HEIGHT = 25;

const homeSpacing = (height: number) => {
  const spacing = { roomy: height >= ROOMY_HEIGHT };
  const others = OTHER_ROWS + (spacing.roomy ? ROOMY_ROWS : 0);

  return { spacing, needsYouRows: Math.max(2, Math.min(NEEDS_YOU_SHOWN, height - others)) };
};

const noJira = async () => ({ ok: true as const, data: [] });

const targetView = ({ target }: NeedsYouItem, jira: AppDefinition['jira']): View | undefined => {
  if (target.kind === 'pull') {
    return { name: 'github-pr-detail', repo: target.repository, prNumber: target.number };
  }

  if (target.kind === 'jira') return jira?.view(target.key);
};

type UseHomeOptions = {
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

export const useHome = ({ onNavigate, onBack, initialRestore }: UseHomeOptions) => {
  const { definition, config, managed } = useApp();
  const { spacing, needsYouRows } = homeSpacing(usePane().height);
  const client = useQueryClient();
  const { toast } = useToast();
  const pulls = useQuery(pullsQuery(definition.githubRepo));

  const jira = useQuery({
    ...jiraQuery(definition.jira?.issues ?? noJira),
    enabled: Boolean(definition.jira),
  });

  const worktrees = useQuery(worktreesQuery(managed));
  const usage = useAiUsageQuery(config.ai_usage);

  // Without Jira no ticket holds a PR back; with Jira, linked PRs wait for its board to be read.
  const items = needsYouItems({
    pulls: pulls.data ?? undefined,
    issues: definition.jira ? jira.data : [],
    // A build without Jira still names pull requests' tickets the default way.
    board: definition.jira?.board ?? DEFAULT_JIRA_BOARD,
    shown: new Set(),
  });

  const navigation = useMenuNavigation({
    total: items.length,
    visibleCount: needsYouRows,
    initialFocusIndex: initialRestore?.kind === 'index' ? initialRestore.index : 0,
  });

  const readListKey = useListKeys();

  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (event.name === 'r') {
      toast('Refreshing...', 'info');
      void client.invalidateQueries({ queryKey: HOME_KEY });
      void client.invalidateQueries({ queryKey: WORKTREES_KEY });
      void usage.refresh();

      return;
    }

    runSelectMenuAction(readListKey(event), {
      focusIndex: navigation.focusIndex,
      total: items.length,
      itemValue: items[navigation.focusIndex]?.id,
      focusNext: navigation.focusNext,
      focusPrev: navigation.focusPrev,
      focusFirst: navigation.focusFirst,
      focusLast: navigation.focusLast,
      onSelect: (id) => {
        const index = items.findIndex((item) => item.id === id);
        const item = items[index];

        const view = item && targetView(item, definition.jira);

        if (view) onNavigate(view, restoreIndex(index));
      },
      onBack,
    });
  });

  return {
    pulls,
    jira: definition.jira ? jira : null,
    worktrees,
    usage,
    items,
    navigation,
    spacing,
  };
};
