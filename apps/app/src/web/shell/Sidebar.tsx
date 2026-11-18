import type { Dashboard } from '@visor/shared/dashboard';
import { carriesItem } from '@visor/shared/web-shell';
import { useId } from 'react';

import { useDashboardView } from '@/web/router/workspace-state';
import { useRevealed } from '@/web/shared/useRevealed';

import { SidebarWorkList } from './SidebarLists';
import { SidebarRail } from './SidebarRail';
import { useSidebarLayout } from './useSidebarLayout';
import './assets/sidebar.css';

type SidebarProps = {
  dashboard?: Dashboard;
  selected: string;
  onSelect: (key: string) => void;
  onNavigate?: () => void;
};

export const Sidebar = ({ dashboard, selected, onSelect, onNavigate }: SidebarProps) => {
  const contentId = useId();
  const [view] = useDashboardView();
  const layout = useSidebarLayout();
  const compact = dashboard?.appearance?.sidebarDensity !== 'comfortable';
  const conversation = carriesItem(view);
  const revealed = useRevealed(!layout.collapsed);

  return (
    <aside
      className="sidebar"
      data-collapsed={layout.collapsed}
      data-reveal={revealed || undefined}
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
      />
    </aside>
  );
};
