import type { Meta, StoryObj } from '@storybook/react-vite';
import { Check } from 'lucide-react';
import { Checkbox } from 'react-aria-components';

const meta = {
  title: 'Controls/Checkbox',
  component: Checkbox,
  args: { className: 'settings-checkbox' },
  render: (args) => (
    <Checkbox {...args}>
      <span className="settings-check-indicator" aria-hidden="true">
        <Check size={14} />
      </span>
      I have saved my changes
    </Checkbox>
  ),
} satisfies Meta<typeof Checkbox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unchecked: Story = {};
export const Checked: Story = { args: { defaultSelected: true } };
export const Disabled: Story = { args: { isDisabled: true } };
