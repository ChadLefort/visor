/* oxlint-disable react-doctor/only-export-components -- The move hook sits beside the menu. */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import { hasStages, type Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { useBottomSheetReady } from '@visor/ui/bottom-sheet/bottom-sheet-state';
import { Button } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import { ArrowLeft, Columns3, FolderGit2, MessagesSquare } from 'lucide-react';
import { type FC, type ReactNode, useEffect, useRef } from 'react';
import { Menu, MenuItem, Popover, SubmenuTrigger, Text } from 'react-aria-components';

import { conversation, keyed } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { useDashboardView, useSelectedTicket } from '@/web/router/workspace-state';

type FlowMove =
  | { action: 'move-to-project'; folder: string }
  | { action: 'add-to-board' }
  | { action: 'continue-as-chat' };

const MOVE_FAILURES: Record<FlowMove['action'], string> = {
  'move-to-project': "Couldn't move it to the project",
  'add-to-board': "Couldn't add it to the Board",
  'continue-as-chat': "Couldn't continue it as a chat",
};

// Chat → Project → Board → Development, and Development back to a chat. Each keeps its conversation.
export const useFlowMove = (ticket: Ticket) => {
  const client = useQueryClient();
  const [, select] = useSelectedTicket();
  const [, setView] = useDashboardView();

  return useMutation({
    mutationKey: ['flow-move', ticket.key],
    retry: false,
    mutationFn: async (move: FlowMove) => {
      const key = keyed(ticket.key);

      if (move.action === 'move-to-project')
        await call(
          conversation['move-to-project'].$post({ ...key, json: { folder: move.folder } }),
        );
      else if (move.action === 'add-to-board') await call(conversation['add-to-board'].$post(key));
      else await call(conversation['continue-as-chat'].$post(key));
    },
    onSuccess: async (_result, { action }) => {
      await refreshDashboard(client, { conversation: ticket.key });

      // The new card waits in the Backlog; a moved conversation reopens where it now lives.
      if (action === 'add-to-board') setView('board');
      else select(ticket.key);
    },
    // The menu has closed by now, so the toast says what didn't move.
    onError: (error, { action }) => toast.error(MOVE_FAILURES[action], { error }),
  });
};

type ProjectMenuItemsProps = {
  projects: NonNullable<Dashboard['projects']>;
  onMove: (move: FlowMove) => void;
  showIcon?: boolean;
};

const ProjectMenuItems: FC<ProjectMenuItemsProps> = ({ projects, onMove, showIcon }) => (
  <>
    {projects.map((project) => (
      <MenuItem
        key={project.path}
        id={project.path}
        textValue={project.name}
        onAction={() => onMove({ action: 'move-to-project', folder: project.path })}
      >
        {showIcon && <FolderGit2 size={16} aria-hidden="true" />}
        <Text slot="label">{project.name}</Text>
      </MenuItem>
    ))}
  </>
);

type FlowActionsMenuProps = { restoreProjectFocus: boolean; children: ReactNode };

export const FlowActionsMenu: FC<FlowActionsMenuProps> = ({ restoreProjectFocus, children }) => {
  const menu = useRef<HTMLDivElement>(null);
  const ready = useBottomSheetReady();

  useEffect(() => {
    if (!restoreProjectFocus || !ready) return;

    // React Aria builds the collection after mounting its menu.
    const frame = requestAnimationFrame(() => {
      menu.current
        ?.querySelector<HTMLElement>('[data-key="move-to-project"]')
        ?.focus({ preventScroll: true });
    });

    return () => cancelAnimationFrame(frame);
  }, [restoreProjectFocus, ready]);

  return (
    <Menu ref={menu} className="run-actions-menu" aria-label="Conversation actions">
      {children}
    </Menu>
  );
};

type FlowProjectsMenuProps = ProjectMenuItemsProps & { onBack: () => void };

export const FlowProjectsMenu: FC<FlowProjectsMenuProps> = ({ onBack, ...props }) => {
  const back = useRef<HTMLButtonElement>(null);
  const ready = useBottomSheetReady();

  useEffect(() => {
    if (ready) back.current?.focus({ preventScroll: true });
  }, [ready]);

  return (
    <>
      <Button ref={back} className="button flow-project-back" onPress={onBack}>
        <ArrowLeft size={16} aria-hidden="true" />
        Back
      </Button>
      <Menu className="run-actions-menu" aria-label="Projects" autoFocus={false}>
        <ProjectMenuItems {...props} showIcon />
      </Menu>
    </>
  );
};

type FlowMenuItemsProps = {
  ticket: Ticket;
  dashboard?: Dashboard;
  onMove: (move: FlowMove) => void;
  onOpenProjects?: () => void;
};

export const FlowMenuItems: FC<FlowMenuItemsProps> = ({
  ticket,
  dashboard,
  onMove,
  onOpenProjects,
}) => {
  if (hasStages(ticket))
    return (
      <MenuItem
        id="continue-as-chat"
        textValue="Continue as chat"
        onAction={() => onMove({ action: 'continue-as-chat' })}
      >
        <MessagesSquare size={16} aria-hidden="true" />
        <Text slot="label">Continue as chat</Text>
      </MenuItem>
    );

  const projects = dashboard?.projects ?? [];

  return (
    <>
      {!ticket.repository && projects.length > 0 && onOpenProjects && (
        <MenuItem
          id="move-to-project"
          textValue="Move to project"
          shouldCloseOnSelect={false}
          onAction={onOpenProjects}
        >
          <FolderGit2 size={16} aria-hidden="true" />
          <Text slot="label">Move to project</Text>
        </MenuItem>
      )}
      {!ticket.repository && projects.length > 0 && !onOpenProjects && (
        <SubmenuTrigger>
          <MenuItem id="move-to-project" textValue="Move to project">
            <FolderGit2 size={16} aria-hidden="true" />
            <Text slot="label">Move to project</Text>
          </MenuItem>
          <Popover className="run-actions-popover">
            <Menu className="run-actions-menu" aria-label="Projects">
              <ProjectMenuItems projects={projects} onMove={onMove} />
            </Menu>
          </Popover>
        </SubmenuTrigger>
      )}
      <MenuItem
        id="add-to-board"
        textValue="Add to board"
        onAction={() => onMove({ action: 'add-to-board' })}
      >
        <Columns3 size={16} aria-hidden="true" />
        <Text slot="label">Add to board</Text>
      </MenuItem>
    </>
  );
};
