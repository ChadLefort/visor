import type { Dashboard } from '@visor/shared/dashboard';
import { carriesItem } from '@visor/shared/web-shell';
import { useId, useState } from 'react';

import { LazyTaskEditor } from '@/web/local-tasks/LazyTaskEditor';
import { useDashboardView } from '@/web/router/workspace-state';

import { SidebarWorkList } from './SidebarLists';
import { SidebarRail } from './SidebarRail';
import { useSidebarLayout } from './useSidebarLayout';
import './assets/sidebar.css';

type SidebarProps = {
  dashboard?: Dashboard;
  selected: string;
  onSelect: (key: string) => void;
  onTaskCreated?: () => void;
  onNavigate?: () => void;
};

export const Sidebar = ({
  dashboard,
  selected,
  onSelect,
  onTaskCreated,
  onNavigate,
}: SidebarProps) => {
  const contentId = useId();
  const [view, setView] = useDashboardView();
  const layout = useSidebarLayout();
  const [creating, setCreating] = useState(false);
  const compact = dashboard?.appearance?.sidebarDensity !== 'comfortable';
  const conversation = carriesItem(view);

  return (
    <aside
      className="sidebar"
      data-collapsed={layout.collapsed}
      data-cards={compact ? 'compact' : undefined}
      aria-label="Development navigation"
    >
      <SidebarRail contentId={contentId} layout={layout} onNavigate={onNavigate} />
      <SidebarWorkList
        dashboard={dashboard}
        view={view}
        contentId={contentId}
        selected={conversation ? selected : ''}
        onSelect={onSelect}
        onNavigate={onNavigate}
        onCreate={() => setCreating(true)}
      />
      {creating && (
        <LazyTaskEditor
          onClose={() => setCreating(false)}
          onSaved={() => {
            setView('board');
            onTaskCreated?.();
          }}
        />
      )}
    </aside>
  );
};
