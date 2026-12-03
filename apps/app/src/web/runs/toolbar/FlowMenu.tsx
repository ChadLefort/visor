/* oxlint-disable react-doctor/only-export-components -- The move hook sits beside the menu. */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { hasStages } from '@visor/shared/types';
import type { Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { useBottomSheetReady } from '@visor/ui/bottom-sheet/bottom-sheet-state';
import { Button } from '@visor/ui/controls/controls';
import { toast } from '@visor/ui/toasts/toast';
import { ArrowLeft, CircleCheck, FolderGit2, MessagesSquare } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { FC, ReactNode } from 'react';
import { Menu, MenuItem, Popover, SubmenuTrigger, Text } from 'react-aria-components';

import { canMarkDone } from '~/web/conversation-actions/menu';
import { conversation, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { useSelectedTicket } from '~/web/router/workspace-state';

type FlowMove =
  | { action: 'move-to-project'; folder: string }
  | { action: 'continue-as-chat' }
  | { action: 'mark-done' };

const MOVE_FAILURES: Record<FlowMove['action'], string> = {
  'move-to-project': "Couldn't move it to the project",
  'continue-as-chat': "Couldn't continue it as a chat",
  'mark-done': "Couldn't mark it done",
};

// Chat → Project, and Development back to a chat. Each keeps its conversation.
export const useFlowMove = (ticket: Ticket) => {
  const client = useQueryClient();
  const [, select] = useSelectedTicket();

  return useMutation({
    mutationKey: ['flow-move', ticket.key],
    retry: false,
    mutationFn: async (move: FlowMove) => {
      const key = keyed(ticket.key);

      if (move.action === 'move-to-project') {
        await call(
          conversation['move-to-project'].$post({ ...key, json: { folder: move.folder } }),
        );
      } else if (move.action === 'mark-done') {
        await call(conversation.finish.$post(key));
      } else await call(conversation['continue-as-chat'].$post(key));
    },
    onSuccess: async () => {
      await refreshDashboard(client, { conversation: ticket.key });

      // A moved conversation reopens where it now lives.
      select(ticket.key);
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
  if (hasStages(ticket)) {
    return (
      <>
        <MenuItem
          id="continue-as-chat"
          textValue="Continue as chat"
          onAction={() => onMove({ action: 'continue-as-chat' })}
        >
          <MessagesSquare size={16} aria-hidden="true" />
          <Text slot="label">Continue as chat</Text>
        </MenuItem>
        {canMarkDone(ticket) && (
          <MenuItem
            id="mark-done"
            textValue="Mark done"
            onAction={() => onMove({ action: 'mark-done' })}
          >
            <CircleCheck size={16} aria-hidden="true" />
            <Text slot="label">Mark done</Text>
          </MenuItem>
        )}
      </>
    );
  }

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
    </>
  );
};
