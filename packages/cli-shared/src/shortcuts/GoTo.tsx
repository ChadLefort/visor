import { basename } from 'node:path';

import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type { Section } from '@visor/cli-shared/app/definition';
import { rootView } from '@visor/cli-shared/app/sections';
import type { View } from '@visor/cli-shared/app/view';
import { useLiveDashboard } from '@visor/cli-shared/chat/backend/live';
import { useGroupItems } from '@visor/cli-shared/chat/palette/useGroupItems';
import { chatGroups } from '@visor/cli-shared/chat/sidebar/chat-groups';
import { useChatPlace } from '@visor/cli-shared/chat/sidebar/place';
import { useWork } from '@visor/cli-shared/features/work/useWork';
import { useWorkItems } from '@visor/cli-shared/features/work/useWorkItems';
import { useWorktreeQueries } from '@visor/cli-shared/features/worktrees/queries';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { paint, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

type GoToProps = { sections: readonly Section[]; navigate: (view: View) => void };

const useChatItems = (navigate: GoToProps['navigate']) => {
  const { dashboard } = useLiveDashboard();
  const place = useChatPlace();
  const openChat = (key: string) => navigate({ name: 'chat', key, fromMenu: true });
  const itemsOf = useGroupItems({ openChat, openNeed: ({ id }) => openChat(id) });

  return itemsOf(chatGroups(dashboard, place));
};

const GoTo = ({ sections, navigate }: GoToProps) => {
  const hex = useHex();
  const { jira } = useApp().definition;
  const { pulls, issues = [], says } = useWork();
  const { issueItem, pullItem } = useWorkItems();
  const worktrees = useQuery(useWorktreeQueries().all());
  const chats = useChatItems(navigate);

  const missing = [
    ...says.map(({ text }) => text),
    ...(worktrees.error ? [`Worktrees: ${worktrees.error.message}`] : []),
  ];

  return (
    <Picker
      title="Go to"
      about={missing.join('  ')}
      wide
      items={[
        ...sections.map((section) => ({
          id: section.id,
          label: section.label,
          detail: section.hint,
          mark: <span fg={paint(hex, section.iconColor)}>{section.icon}</span>,
          group: 'Pages',
          run: () => navigate(rootView(section)),
        })),
        ...chats,
        ...[...(pulls?.reviewing ?? []), ...(pulls?.authored ?? [])].map((pull) =>
          pullItem(pull, () =>
            navigate({ name: 'github-pr-detail', repo: pull.repository, prNumber: pull.number }),
          ),
        ),
        ...(jira
          ? issues.map((issue) => issueItem(issue, () => navigate(jira.view(issue.key))))
          : []),
        ...(worktrees.data?.worktrees ?? []).map(({ path, branch }) => ({
          id: path,
          label: basename(path),
          detail: branch,
          group: 'Worktrees',
          mark: <span fg={hex.success}>{icons.worktree}</span>,
          run: () => navigate({ name: 'worktrees', at: path }),
        })),
      ]}
      empty=""
    />
  );
};

export const showGoTo = (props: GoToProps) => showPopup(<GoTo {...props} />);
