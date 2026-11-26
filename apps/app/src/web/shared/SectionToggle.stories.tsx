import type { Meta, StoryObj } from '@storybook/react-vite';
import { useId, useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';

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

export const Toggle: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: /Tickets/ });

    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(trigger);
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'));
    await expect(canvas.getByText('No tickets need your attention.')).not.toBeVisible();

    await userEvent.click(trigger);
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'));
    await waitFor(() => expect(canvas.getByText('No tickets need your attention.')).toBeVisible());
  },
};
