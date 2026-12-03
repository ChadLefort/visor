import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { PasswordField } from './PasswordField';

const ControlledPassword = ({
  initial = '',
  ...props
}: Omit<React.ComponentProps<typeof PasswordField>, 'value' | 'onChange'> & {
  initial?: string;
}) => {
  const [value, setValue] = useState(initial);

  return <PasswordField {...props} value={value} onChange={setValue} />;
};

const meta = {
  title: 'Controls/PasswordField',
  component: PasswordField,
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <div style={{ width: 320 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PasswordField>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { label: 'Password', autoComplete: 'current-password' },
  render: (args) => <ControlledPassword {...args} />,
};

export const WithStrengthWeak: Story = {
  args: {
    label: 'New password',
    description: '12 to 128 characters.',
    autoComplete: 'new-password',
    showStrength: true,
    disallow: ['chad'],
  },
  render: (args) => <ControlledPassword {...args} initial="chad123456789" />,
};

export const WithStrengthStrong: Story = {
  args: {
    label: 'New password',
    description: '12 to 128 characters.',
    autoComplete: 'new-password',
    showStrength: true,
  },
  render: (args) => <ControlledPassword {...args} initial="correct horse battery staple" />,
};

export const Revealed: Story = {
  args: {
    label: 'Password',
    autoComplete: 'current-password',
  },
  render: (args) => <ControlledPassword {...args} initial="correct horse battery staple" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole('button', { name: 'Show password' });

    await userEvent.click(toggle);
    await expect(canvas.getByRole('button', { name: 'Show password' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  },
};

export const Invalid: Story = {
  args: {
    label: 'Confirm password',
    isInvalid: true,
    errorMessage: "The passwords don't match.",
  },
  render: (args) => <ControlledPassword {...args} initial="different-password" />,
};

export const Disabled: Story = {
  args: {
    label: 'New password',
    description: 'Open Settings from a verified local app launch to set the first password.',
    isDisabled: true,
  },
  render: (args) => <ControlledPassword {...args} />,
};
