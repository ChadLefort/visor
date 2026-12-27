import { Link } from '@tanstack/react-router';
import { FILE_TREE_ID, toggleFileTree, useFileTreeOpen } from '@visor/editor/browser/file-tree';
import { railGroups, VIEWS } from '@visor/shared/navigation/views';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { coarsePointer } from '@visor/ui/responsive/media-query';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { PanelLeft, Settings } from 'lucide-react';
import { Fragment } from 'react';
import type { DragEvent } from 'react';
import { mergeProps } from 'react-aria';
import { Button } from 'react-aria-components';
import { createPortal } from 'react-dom';

import { useDashboardPart } from '~/web/data/dashboard';
import { AppMenu } from '~/web/help/AppMenu';
import { PAGE_DRAG, useCanSplit, useTiled } from '~/web/panes/window/pane-window';
import { viewPath } from '~/web/router/search';
import { useDashboardView } from '~/web/router/workspace-state';
import { dueTodayCount } from '~/web/todos/due-count';
import { useViews } from '~/web/views/useViews';
import { VIEW_ICONS } from '~/web/views/view-icons';
import { usePaneJump } from '~/web/vim/usePaneJump';

import { useExpandedRail } from './ExpandedNavigation';
import { SidebarToggle } from './SidebarToggle';
import type { useSidebarLayout } from './useSidebarLayout';

type SidebarRailProps = {
  contentId: string;
  layout: ReturnType<typeof useSidebarLayout>;
  onNavigate?: () => void;
};

type SidebarRailContentProps = SidebarRailProps & {
  sidebarId?: string;
};

const WorkspaceViews = ({ onNavigate }: Pick<SidebarRailProps, 'onNavigate'>) => {
  const [view, setView] = useDashboardView();
  const { order, shown } = useViews();
  const draggable = useCanSplit() && !coarsePointer();
  // The number only, so the rail draws again when it changes rather than with every todo edit.
  const due = useDashboardPart(({ todos }) => dueTodayCount(todos)).data ?? 0;

  return (
    <nav className="workspace-views" aria-label="Workspace views">
      {railGroups(order, shown, VIEWS).map((group, index) => (
        <Fragment key={group[0]?.id}>
          {index > 0 && <hr className="workspace-divider" />}
          {group.map(({ id, title, railLabel = title }) => {
            const Icon = VIEW_ICONS[id];
            const count = id === 'todos' && due > 0 ? due : undefined;

            return (
              <TooltipTrigger key={id}>
                <Button
                  className="workspace-nav"
                  aria-label={count ? `${railLabel}, ${count} due today` : railLabel}
                  aria-current={view === id ? 'page' : undefined}
                  render={(props) => (
                    <button
                      {...mergeProps(props, {
                        draggable,
                        onDragStart: ({ dataTransfer }: DragEvent<HTMLButtonElement>) =>
                          dataTransfer.setData(PAGE_DRAG, viewPath(id)),
                      })}
                      type="button"
                    />
                  )}
                  onPress={() => {
                    setView(id);
                    onNavigate?.();
                  }}
                >
                  <Icon size={19} />
                  {count !== undefined && (
                    <b className="workspace-nav-count" aria-hidden="true">
                      {count > 99 ? '99+' : count}
                    </b>
                  )}
                  <span>{railLabel}</span>
                </Button>
                <Tooltip placement="end">{railLabel}</Tooltip>
              </TooltipTrigger>
            );
          })}
        </Fragment>
      ))}
    </nav>
  );
};

export const SidebarRail = (props: SidebarRailProps) => {
  const target = useExpandedRail();

  if (!target) return <SidebarRailContent {...props} />;

  return createPortal(
    <SidebarRailContent
      {...props}
      sidebarId={target.sidebarId}
      onNavigate={() => {
        props.onNavigate?.();
        target.onNavigate();
      }}
    />,
    target.element,
  );
};

// Code has no sidebar list, so the rail's toggle collapses its file tree instead.
const FilesToggle = () => {
  // The rail shows only on wider windows, where the tree starts open.
  const open = useFileTreeOpen() ?? true;

  return (
    <SidebarToggle
      contentId={FILE_TREE_ID}
      layout={{
        collapsed: !open,
        toggle: () => toggleFileTree(open),
      }}
      name="files"
    />
  );
};

const SidebarRailContent = ({
  contentId,
  layout,
  sidebarId,
  onNavigate,
}: SidebarRailContentProps) => {
  const [view] = useDashboardView();
  const tiled = useTiled();
  const jump = usePaneJump({ leader: 'leader.go-rail', icon: PanelLeft });

  return (
    <div className="sidebar-rail" {...{ [VIM.pane]: true, [VIM.controls]: true }} {...jump}>
      <div className="sidebar-heading">
        <AppMenu />
        <Link to="/" className="brand" aria-label="Visor home" onClick={onNavigate}>
          <span className="brand-icon">
            <MascotMark />
          </span>
        </Link>
        {sidebarId ? (
          <SidebarToggle contentId={layout.collapsed ? undefined : sidebarId} layout={layout} />
        ) : view === 'code' && !tiled ? (
          <FilesToggle />
        ) : (
          <SidebarToggle contentId={contentId} layout={layout} />
        )}
      </div>
      <WorkspaceViews onNavigate={onNavigate} />
      <div className="sidebar-footer">
        <TooltipTrigger>
          <Link
            to="/settings"
            search={(previous) => previous}
            className="sidebar-settings"
            aria-label="Settings"
            onClick={onNavigate}
          >
            <Settings size={20} />
            <span>Settings</span>
          </Link>
          <Tooltip placement="end">Settings</Tooltip>
        </TooltipTrigger>
      </div>
    </div>
  );
};
