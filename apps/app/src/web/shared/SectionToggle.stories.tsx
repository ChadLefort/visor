import type { Meta, StoryObj } from '@storybook/react-vite';
import { useId, useState } from 'react';

import { SectionToggle } from './SectionToggle';

const meta = {
  title: 'Content/SectionHeading',
  component: SectionToggle,
  args: { label: 'Tickets', count: 3, collapsed: false, controls: '', onToggle: () => {} },
  render: (args) => {
    const [collapsed, setCollapsed] = useState(args.collapsed);
    const id = useId();

    return (
      <section aria-label={args.label}>
        <h2 className="ticket-heading">
          <SectionToggle
            {...args}
            controls={id}
            collapsed={collapsed}
            onToggle={() => setCollapsed(!collapsed)}
          />
        </h2>
        <div id={id} hidden={collapsed}>
          No tickets need your attention.
        </div>
      </section>
    );
  },
} satisfies Meta<typeof SectionToggle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Expanded: Story = {};
export const Collapsed: Story = { args: { collapsed: true } };
export const Empty: Story = { args: { count: 0 } };
