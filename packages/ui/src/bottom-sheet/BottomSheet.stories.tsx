import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { DialogTrigger, Menu, MenuItem } from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../controls/controls';
import { ResponsivePopover } from '../responsive/ResponsivePopover';
import { BottomSheet } from './BottomSheet';

const meta = {
  title: 'Overlays/BottomSheet',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const OpenSheet: Story = {
  render: () => {
    const [open, setOpen] = useState(false);
    const [chosen, setChosen] = useState('');

    return (
      <>
        <Button className="button" onPress={() => setOpen(true)}>
          Open sheet
        </Button>
        {chosen && <p role="status">Selected: {chosen}</p>}
        <BottomSheet isOpen={open} onOpenChange={setOpen} title="Run actions">
          <Menu
            aria-label="Run actions"
            onAction={(key) => {
              setChosen(String(key));
              setOpen(false);
            }}
          >
            <MenuItem id="restart">Restart run</MenuItem>
            <MenuItem id="diff">Open diff</MenuItem>
            <MenuItem id="archive">Archive conversation</MenuItem>
          </Menu>
        </BottomSheet>
      </>
    );
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open sheet' }));
    await expect(
      await within(document.body).findByRole('dialog', { name: 'Run actions' }),
    ).toBeVisible();
  },
};

export const ResponsivePopoverStory: Story = {
  name: 'ResponsivePopover',
  render: () => (
    <DialogTrigger>
      <Button className="button">Filter options</Button>
      <ResponsivePopover
        title="Filter options"
        className="popover"
        dialogClassName="story-card"
        placement="bottom start"
      >
        {({ close }) => (
          <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
            <p style={{ margin: 0, color: 'var(--muted)', fontSize: 'var(--text-sm)' }}>
              Shows as a popover on desktop and a bottom sheet on phones.
            </p>
            <Button className="button button-primary" onPress={close}>
              Done
            </Button>
          </div>
        )}
      </ResponsivePopover>
    </DialogTrigger>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Filter options' }));
    await expect(
      await within(document.body).findByRole('dialog', { name: 'Filter options' }),
    ).toBeVisible();
  },
};
