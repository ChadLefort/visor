import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

import { Tooltip, TooltipTrigger } from './controls';

const meta = {
  title: 'Controls/Tooltip',
  render: () => (
    <TooltipTrigger>
      <Button className="button">Publish</Button>
      <Tooltip placement="bottom">Push the branch and open a pull request</Tooltip>
    </TooltipTrigger>
  ),
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole('button')).toHaveFocus();
    await expect(await within(document.body).findByRole('tooltip')).toBeVisible();
  },
};
