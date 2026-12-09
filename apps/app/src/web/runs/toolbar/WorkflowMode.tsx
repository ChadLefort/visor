import type { Ticket } from '@visor/shared/chats/ticket';
import { IconButton } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { Hand, Zap } from 'lucide-react';
import type { FC } from 'react';
import { Header, Menu, MenuItem, MenuSection, MenuTrigger, Text } from 'react-aria-components';

import type { useTicketAction } from '../ticket-actions';

// The toolbar owns the change, so its toast shows once the menu closes.
type WorkflowModeProps = { ticket: Ticket; action: ReturnType<typeof useTicketAction> };

const LABELS = { manual: 'Manual', auto: 'Auto' } as const;

export const WorkflowModeMenuSection: FC<WorkflowModeProps> = ({ ticket, action }) => (
  <MenuSection
    id="workflow-mode"
    selectionMode="single"
    selectedKeys={[ticket.mode]}
    onSelectionChange={(keys) => {
      if (keys === 'all') return;

      const [mode] = keys;

      if ((mode === 'manual' || mode === 'auto') && mode !== ticket.mode) {
        action.mutate({ action: 'mode', mode });
      }
    }}
  >
    <Header>Workflow mode</Header>
    <MenuItem id="manual" textValue="Manual" isDisabled={action.isPending}>
      <Hand size={16} aria-hidden="true" />
      <Text slot="label">Manual</Text>
      <Text slot="description">Pause after each stage</Text>
    </MenuItem>
    <MenuItem id="auto" textValue="Auto" isDisabled={action.isPending}>
      <Zap size={16} aria-hidden="true" />
      <Text slot="label">Auto</Text>
      <Text slot="description">Continue until blocked</Text>
    </MenuItem>
  </MenuSection>
);

export const WorkflowModePicker: FC<WorkflowModeProps> = ({ ticket, action }) => (
  <MenuTrigger>
    <IconButton label={`Workflow mode: ${LABELS[ticket.mode]}`} className="workflow-mode-trigger">
      {ticket.mode === 'auto' ? (
        <Zap size={18} aria-hidden="true" />
      ) : (
        <Hand size={18} aria-hidden="true" />
      )}
    </IconButton>
    <ResponsivePopover title="Workflow mode" className="run-actions-popover" placement="bottom end">
      <Menu className="run-actions-menu" aria-label="Workflow mode">
        <WorkflowModeMenuSection ticket={ticket} action={action} />
      </Menu>
    </ResponsivePopover>
  </MenuTrigger>
);
