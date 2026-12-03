import type { Meta, StoryObj } from '@storybook/react-vite';
import { SwitchButton, SwitchField } from 'react-aria-components';

const meta = {
  title: 'Controls/Switch',
  component: SwitchField,
  render: (args) => (
    <SwitchField {...args}>
      <SwitchButton className="switch">
        Auto mode
        <span className="switch-track" aria-hidden="true" />
      </SwitchButton>
    </SwitchField>
  ),
} satisfies Meta<typeof SwitchField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Off: Story = {};
export const On: Story = { args: { defaultSelected: true } };
export const Disabled: Story = { args: { isDisabled: true, defaultSelected: true } };
