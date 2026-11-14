import type { Meta, StoryObj } from '@storybook/react-vite';
import { Switch } from 'react-aria-components';

const meta = {
  title: 'Controls/Switch',
  component: Switch,
  args: { className: 'switch' },
  render: (args) => (
    <Switch {...args}>
      Auto mode
      <span className="switch-track" aria-hidden="true" />
    </Switch>
  ),
} satisfies Meta<typeof Switch>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Off: Story = {};
export const On: Story = { args: { defaultSelected: true } };
export const Disabled: Story = { args: { isDisabled: true, defaultSelected: true } };
