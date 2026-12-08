import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import { HelpTip } from './HelpTip';

const meta = {
  title: 'Controls/HelpTip',
  component: HelpTip,
  args: {
    label: 'About automatic runs',
    children: 'Automatic runs start when a Jira ticket moves to Ready and pause on blockers.',
  },
} satisfies Meta<typeof HelpTip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(
      within(canvasElement).getByRole('button', { name: 'About automatic runs' }),
    ).toHaveFocus();
    await expect(await within(document.body).findByRole('tooltip')).toBeVisible();
  },
};
