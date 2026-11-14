import type { Meta, StoryObj } from '@storybook/react-vite';
import { FieldError, Label, Text, TextField } from 'react-aria-components';

import { Input, TextArea } from './controls';

const meta = {
  title: 'Controls/TextField',
  component: TextField,
  args: { className: 'field' },
  render: (args) => (
    <TextField {...args}>
      <Label>Project name</Label>
      <Input placeholder="For example, Visor" />
      <Text slot="description">Shown in the sidebar.</Text>
      <FieldError>A project with this name already exists.</FieldError>
    </TextField>
  ),
} satisfies Meta<typeof TextField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const Filled: Story = { args: { defaultValue: 'Visor' } };
export const Invalid: Story = { args: { defaultValue: 'Visor', isInvalid: true } };
export const Disabled: Story = { args: { defaultValue: 'Visor', isDisabled: true } };

export const Multiline: Story = {
  render: () => (
    <TextField className="field" defaultValue="Run the focused checks before publishing.">
      <Label>Instructions</Label>
      <TextArea rows={3} />
    </TextField>
  ),
};
