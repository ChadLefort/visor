import type { Meta, StoryObj } from '@storybook/react-vite';
import type { TicketStatus } from '@visor/shared/chats/ticket';
import { Button } from 'react-aria-components';

import { Empty, Loading, StatusIcon } from './ui';

const STATUSES: TicketStatus[] = [
  'running',
  'waiting',
  'approval',
  'blocked',
  'completed',
  'stopped',
];

const meta = {
  title: 'Content/Feedback',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const StatusIcons: Story = {
  render: () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
      {STATUSES.map((status) => (
        <StatusIcon key={status} status={status} />
      ))}
    </div>
  ),
};

export const LoadingPlaceholder: Story = {
  render: () => <Loading label="Loading tickets" rows={3} />,
};

export const EmptyState: Story = {
  render: () => (
    <Empty
      title="No open runs"
      action={<Button className="button button-primary">Start a run</Button>}
    >
      Tickets you assign to Visor appear here once a run starts.
    </Empty>
  ),
};
