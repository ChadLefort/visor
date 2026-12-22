import type { Dashboard } from '@visor/shared/home/dashboard';
import type { RemoteItem } from '@visor/shared/needs-you/priority';
import { sectionItems } from '@visor/shared/sections/section-items';
import { sectionProject } from '@visor/shared/sections/sections';
import type { FC } from 'react';

import { useChatProject } from '~/web/chats/hooks';
import { ProjectList } from '~/web/chats/projects/ProjectList';
import type { ProjectSplit } from '~/web/orchestration/fold';
import { sectionHolding } from '~/web/sections/sections';
import { JiraCandidates, UnsortedTickets } from '~/web/tickets/SidebarTickets';

type WorkListProps = {
  dashboard: Dashboard;
  excluded: ReadonlySet<string>;
  splits: ProjectSplit<RemoteItem>[];
  selected: string;
  onSelect: (key: string) => void;
  onNavigate?: () => void;
};

export const WorkList: FC<WorkListProps> = ({
  dashboard,
  excluded,
  splits,
  selected,
  onSelect,
  onNavigate,
}) => {
  const chatProject = useChatProject();
  const holding = sectionHolding(dashboard, selected);

  return (
    <>
      <UnsortedTickets
        tickets={sectionItems(dashboard, 'unsorted', excluded)}
        selected={selected}
        onSelect={onSelect}
      />
      <ProjectList
        dashboard={dashboard}
        excluded={excluded}
        splits={splits}
        selected={selected}
        activeProject={(holding && sectionProject(holding)) ?? chatProject}
        onSelect={onSelect}
      />
      {dashboard.jira.panel && (
        <JiraCandidates dashboard={dashboard} onSelect={onSelect} onNavigate={onNavigate} />
      )}
    </>
  );
};
