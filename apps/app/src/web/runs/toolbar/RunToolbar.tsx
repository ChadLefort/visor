import { EditorLaunchError } from '@visor/editor/open-in/OpenInEditor';
import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import { IconButton } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { Archive, ArchiveRestore, Ellipsis, Pencil, Search, Trash2 } from 'lucide-react';
import { type FC, type ReactNode, type RefObject, useRef, useState } from 'react';
import { MenuItem, MenuTrigger, Separator, Text } from 'react-aria-components';

import { openCommandPalette } from '@/web/commands/CommandPalette';

import { useTicketAction } from '../ticket-actions';
import { FlowActionsMenu, FlowMenuItems, FlowProjectsMenu, useFlowMove } from './FlowMenu';
import {
  type ToolbarState,
  type ToolbarVisibility,
  useToolbarState,
  useToolbarVisibility,
} from './toolbar-state';
import { CodeMenuItems, DesktopCodeActions } from './ToolbarCodeActions';
import { ToolbarDialogs } from './ToolbarDialogs';
import { WorkflowModeMenuSection, WorkflowModePicker } from './WorkflowMode';
import '../assets/toolbar.css';

type RunToolbarProps = {
  ticket: Ticket;
  dashboard?: Dashboard;
  actions?: ReactNode;
  renderMenuActions?: (visible: ToolbarVisibility) => ReactNode;
  trailingActions?: ReactNode;
  onLocalTaskDeleted?: (id: string) => void;
};

type TicketAction = ReturnType<typeof useTicketAction>;

type FlowMove = ReturnType<typeof useFlowMove>;

export const RunToolbar: FC<RunToolbarProps> = ({
  ticket,
  dashboard,
  actions,
  renderMenuActions,
  trailingActions,
  onLocalTaskDeleted,
}) => {
  const toolbar = useToolbarState(ticket, dashboard);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const visible = useToolbarVisibility(toolbarRef);
  const overflowRef = useRef<HTMLDivElement>(null);
  // The mode menu closes before the change lands, so the toast says when it fails.
  const action = useTicketAction(ticket.key, { toastFailures: true });
  const move = useFlowMove(ticket);

  return (
    <div className="run-toolbar-region">
      <div ref={toolbarRef} className="run-toolbar" role="group" aria-label="Conversation controls">
        <ToolbarTools
          ticket={ticket}
          toolbar={toolbar}
          action={action}
          actions={actions}
          trailingActions={trailingActions}
        />
        <div className="run-toolbar-layout" data-toolbar-layout>
          {trailingActions}
        </div>
        <OverflowActions
          ticket={ticket}
          dashboard={dashboard}
          toolbar={toolbar}
          visible={visible}
          move={move}
          action={action}
          renderMenuActions={renderMenuActions}
          overflowRef={overflowRef}
        />
      </div>
      <ToolbarDialogs
        ticket={ticket}
        toolbar={toolbar}
        overflowRef={overflowRef}
        codeVisible={visible.code}
        onLocalTaskDeleted={onLocalTaskDeleted}
      />
      <ToolbarFeedback toolbar={toolbar} />
    </div>
  );
};

const ToolbarFeedback: FC<{ toolbar: ToolbarState }> = ({ toolbar }) =>
  toolbar.folder && (
    <EditorLaunchError selection={{ folder: toolbar.folder }} launch={toolbar.editor} />
  );

type ToolbarToolsProps = Pick<RunToolbarProps, 'ticket' | 'actions' | 'trailingActions'> & {
  toolbar: ToolbarState;
  action: TicketAction;
};

const ToolbarTools: FC<ToolbarToolsProps> = ({
  ticket,
  toolbar,
  action,
  actions,
  trailingActions,
}) => (
  <>
    {!toolbar.chat && (
      <div
        data-toolbar-action="workflow"
        className="run-toolbar-desktop run-toolbar-mode run-toolbar-group"
      >
        <WorkflowModePicker ticket={ticket} action={action} />
      </div>
    )}
    {(toolbar.coding || actions) && (
      <div
        className={`run-toolbar-tools${trailingActions ? ' run-toolbar-group' : ''}`}
        data-has-actions={Boolean(actions) || undefined}
      >
        <DesktopCodeActions ticket={ticket} toolbar={toolbar} />
        {actions}
      </div>
    )}
  </>
);

type OverflowActionsProps = Pick<RunToolbarProps, 'ticket' | 'dashboard' | 'renderMenuActions'> & {
  toolbar: ToolbarState;
  visible: ToolbarVisibility;
  move: FlowMove;
  action: TicketAction;
  overflowRef: RefObject<HTMLDivElement | null>;
};

const useOverflowNavigation = () => {
  const [open, setOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [restoreProjectFocus, setRestoreProjectFocus] = useState(false);

  return {
    open,
    projectsOpen,
    restoreProjectFocus,
    openProjects: () => setProjectsOpen(true),
    back: () => {
      setProjectsOpen(false);
      setRestoreProjectFocus(true);
    },
    onOpenChange: (value: boolean) => {
      setOpen(value);

      if (!value) {
        setProjectsOpen(false);
        setRestoreProjectFocus(false);
      }
    },
  };
};

const OverflowActions = (props: OverflowActionsProps) => {
  const { dashboard, overflowRef, move } = props;
  const isMobile = useIsMobile();
  const navigation = useOverflowNavigation();

  return (
    <div className="run-toolbar-overflow" ref={overflowRef}>
      <MenuTrigger isOpen={navigation.open} onOpenChange={navigation.onOpenChange}>
        <IconButton label="More conversation actions">
          <Ellipsis size={18} />
        </IconButton>
        <ResponsivePopover
          title={isMobile && navigation.projectsOpen ? 'Projects' : 'Conversation actions'}
          className="run-actions-popover"
          placement="bottom end"
        >
          {isMobile && navigation.projectsOpen ? (
            <FlowProjectsMenu
              projects={dashboard?.projects ?? []}
              onMove={move.mutate}
              onBack={navigation.back}
            />
          ) : (
            <FlowActionsMenu restoreProjectFocus={navigation.restoreProjectFocus}>
              <OverflowMenuItems
                {...props}
                onOpenProjects={isMobile ? navigation.openProjects : undefined}
                isMobile={isMobile}
              />
            </FlowActionsMenu>
          )}
        </ResponsivePopover>
      </MenuTrigger>
    </div>
  );
};

type OverflowMenuItemsProps = Omit<OverflowActionsProps, 'overflowRef'> & {
  onOpenProjects?: () => void;
  isMobile: boolean;
};

// A phone's conversation heading stands in for the top bar, so search lives here.
const SearchMenuItem = () => (
  <>
    <MenuItem id="palette" textValue="Search" onAction={openCommandPalette}>
      <Search size={16} aria-hidden="true" />
      <Text slot="label">Search</Text>
    </MenuItem>
    <Separator />
  </>
);

const OverflowMenuItems: FC<OverflowMenuItemsProps> = ({
  ticket,
  dashboard,
  renderMenuActions,
  toolbar,
  visible,
  move,
  action,
  onOpenProjects,
  isMobile,
}) => (
  <>
    {isMobile && <SearchMenuItem />}
    <CodeMenuItems toolbar={toolbar} visible={visible.code} />
    {toolbar.coding && <Separator />}
    {renderMenuActions?.(visible)}
    <FlowMenuItems
      ticket={ticket}
      dashboard={dashboard}
      onMove={move.mutate}
      onOpenProjects={onOpenProjects}
    />
    <ArchiveMenuItem toolbar={toolbar} />
    {!toolbar.chat && !visible.workflow && <Separator />}
    {!toolbar.chat && !visible.workflow && (
      <WorkflowModeMenuSection ticket={ticket} action={action} />
    )}
    <Separator />
    {toolbar.chat && (
      <MenuItem id="rename" textValue="Rename" onAction={toolbar.openRename}>
        <Pencil size={16} aria-hidden="true" />
        <Text slot="label">Rename</Text>
      </MenuItem>
    )}
    <RemoveMenuItem toolbar={toolbar} />
  </>
);

const ArchiveMenuItem = ({ toolbar }: { toolbar: ToolbarState }) => {
  const { archived, toggle, pending } = toolbar.archive;
  const label = archived ? 'Unarchive' : 'Archive';
  const Icon = archived ? ArchiveRestore : Archive;

  return (
    <MenuItem id="archive" textValue={label} isDisabled={pending} onAction={toggle}>
      <Icon size={16} aria-hidden="true" />
      <Text slot="label">{label}</Text>
    </MenuItem>
  );
};

type RemoveMenuItemProps = { toolbar: ToolbarState };

const RemoveMenuItem = ({ toolbar }: RemoveMenuItemProps) => {
  if (toolbar.localTask)
    return (
      <MenuItem
        id="delete-local-task"
        className="run-action-danger"
        textValue="Delete local task"
        onAction={() => toolbar.setDeleteOpen(true)}
      >
        <Trash2 size={16} aria-hidden="true" />
        <Text slot="label">Delete local task</Text>
      </MenuItem>
    );

  return (
    <MenuItem
      id="remove"
      className="run-action-danger"
      textValue="Remove"
      onAction={() => toolbar.setRemoveOpen(true)}
    >
      <Trash2 size={16} aria-hidden="true" />
      <Text slot="label">Remove</Text>
    </MenuItem>
  );
};
