import { useApp } from '@visor/cli-shared/app/context';
import { useLiveDashboard } from '@visor/cli-shared/chat/backend/live';
import { useOpenLink, useOpenView } from '@visor/cli-shared/chat/backend/useOpenLink';
import { needRow } from '@visor/cli-shared/chat/needs/need-row';
import { usePulls } from '@visor/cli-shared/features/github/usePulls';
import { useJiraIssues } from '@visor/cli-shared/features/jira/queries';
import type { RowGroup } from '@visor/cli-shared/page/groups';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import type { SaysProps } from '@visor/cli-shared/page/Says';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import { itemNeed, needsNow } from '@visor/shared/needs-you/listed-needs';
import { NEEDS_YOU_SHOWN, needsYouItems } from '@visor/shared/needs-you/needs-you';

const NO_CHECKOUT: SaysProps = {
  text: 'Run this from a GitHub checkout to see its pull requests.',
};

const waitingChats = (dashboard: Dashboard | undefined) =>
  dashboard ? needsNow(dashboard, Date.now()).waiting : [];

const failed = (source: string, { message }: Error): SaysProps => ({
  text: message.startsWith(source) ? message : `${source}: ${message}`,
  failed: true,
});

const useNeeds = (chats: readonly Ticket[]) => {
  const { jira } = useApp().definition;
  const { lost, error, pulls } = usePulls();
  const issues = useJiraIssues();

  const github = () => {
    if (lost) return [NO_CHECKOUT];

    if (error) return [failed('GitHub', error)];

    return pulls ? [] : [{ text: 'Reading GitHub...' }];
  };

  const tickets = () => {
    if (issues.error) return [failed('Jira', issues.error)];

    return jira && !issues.data ? [{ text: 'Reading Jira...' }] : [];
  };

  return {
    needs: needsYouItems({
      pulls,
      issues: jira ? issues.data : [],
      board: jira?.board ?? DEFAULT_JIRA_BOARD,
      shown: new Set(chats.map(({ key }) => key)),
    }),
    says: [...github(), ...tickets()],
  };
};

const folded = (rows: PageRow[]): PageRow[] => {
  const rest = rows.slice(NEEDS_YOU_SHOWN);

  return rest.length
    ? [
        ...rows.slice(0, NEEDS_YOU_SHOWN),
        { id: 'more needs', start: <Says text={`${rest.length} more`} />, rows: rest },
      ]
    : rows;
};

export const useNeedsGroup = (): RowGroup => {
  const { dashboard } = useLiveDashboard();
  const chats = waitingChats(dashboard);
  const { needs, says } = useNeeds(chats);
  const openLink = useOpenLink();
  const openView = useOpenView();

  const rows = [
    ...needs.map((need) =>
      needRow({ kind: 'need', id: need.id, need }, () => openLink(need.target)),
    ),
    ...chats.map((chat) =>
      needRow(itemNeed(chat), () => openView({ name: 'chat', key: chat.key, fromMenu: true })),
    ),
  ];

  return {
    id: 'needs',
    label: 'Needs you',
    note: rows.length ? String(rows.length) : undefined,
    says: rows.length || says.length ? undefined : { text: 'Nothing needs you right now.' },
    rows: [...folded(rows), ...says.map((each) => ({ id: each.text, start: <Says {...each} /> }))],
  };
};
