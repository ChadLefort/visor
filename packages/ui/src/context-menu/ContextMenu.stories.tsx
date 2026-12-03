import type { Meta, StoryObj } from '@storybook/react-vite';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import { Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from '../controls/controls';
import { ContextMenuProvider, useContextMenu } from './ContextMenu';

const ContextTarget = () => {
  const open = useContextMenu();

  return (
    <Button
      className="button"
      onContextMenu={(event) =>
        open?.(event, [
          [
            { id: 'rename', label: 'Rename', icon: Pencil },
            { id: 'copy', label: 'Copy path', icon: Copy, shortcut: '⌘C' },
          ],
          [{ id: 'remove', label: 'Remove', icon: Trash2, tone: 'danger' }],
        ])
      }
    >
      Right-click Visor
    </Button>
  );
};

const meta = {
  title: 'Overlays/Menu',
  render: () => (
    <MenuTrigger>
      <Button className="button">Project actions</Button>
      <Popover className="popover context-menu">
        <Menu aria-label="Project actions">
          <MenuItem id="rename">Rename</MenuItem>
          <MenuItem id="copy">Copy path</MenuItem>
          <MenuItem id="archive" isDisabled>
            Archive
          </MenuItem>
          <MenuItem id="remove" data-tone="danger">
            Remove
          </MenuItem>
        </Menu>
      </Popover>
    </MenuTrigger>
  ),
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button'));
    await expect(within(document.body).getByRole('menu')).toBeVisible();
  },
};

export const ContextMenu: Story = {
  render: () => (
    <ContextMenuProvider>
      <ContextTarget />
    </ContextMenuProvider>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.pointer({
      target: within(canvasElement).getByRole('button'),
      keys: '[MouseRight]',
    });
    await expect(within(document.body).getByRole('menu', { name: 'Actions' })).toBeVisible();
  },
};
