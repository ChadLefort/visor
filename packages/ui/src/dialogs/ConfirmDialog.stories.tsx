import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Button } from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

import { ConfirmDialog } from './ConfirmDialog';

const meta = {
  title: 'Overlays/ConfirmDialog',
  component: ConfirmDialog,
  args: {
    title: 'Remove Visor?',
    confirmLabel: 'Remove',
    pendingLabel: 'Removing…',
    children: (
      <p>Its services stop and it leaves the list. The worktree and branch stay on disk.</p>
    ),
    isOpen: false,
    onOpenChange: () => {},
    onConfirm: () => {},
  },
  render: (args) => {
    const [open, setOpen] = useState(false);

    return (
      <>
        <Button className="button" onPress={() => setOpen(true)}>
          Remove project
        </Button>
        <ConfirmDialog
          {...args}
          isOpen={open}
          onOpenChange={setOpen}
          onConfirm={() => setOpen(false)}
        />
      </>
    );
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button'));
    await expect(within(document.body).getByRole('alertdialog')).toBeVisible();
  },
} satisfies Meta<typeof ConfirmDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Destructive: Story = {};

export const Primary: Story = {
  args: { title: 'Restart Visor?', confirmLabel: 'Restart', tone: 'primary' },
};

export const Pending: Story = { args: { action: { isPending: true } } };

export const Failed: Story = {
  args: {
    action: {
      isPending: false,
      error: new Error('Could not stop the services. Try again.'),
      reset: () => {},
    },
  },
};
