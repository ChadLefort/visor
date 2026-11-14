import type { Meta, StoryObj } from '@storybook/react-vite';
import { Check, ChevronDown } from 'lucide-react';
import { Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from './controls';

const meta = {
  title: 'Controls/Select',
  component: Select,
  args: { className: 'field', defaultSelectedKey: 'auto' },
  render: (args) => (
    <Select {...args}>
      <Label>Workflow mode</Label>
      <Button className="select-trigger">
        <SelectValue />
        <ChevronDown size={16} />
      </Button>
      <Popover className="popover">
        <ListBox disabledKeys={['paused']}>
          {['manual', 'auto', 'paused'].map((id) => (
            <ListBoxItem key={id} id={id} textValue={id}>
              {({ isSelected }) => (
                <>
                  <span>{id}</span>
                  {isSelected && <Check size={16} aria-hidden="true" />}
                </>
              )}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  ),
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Selected: Story = {};
export const Disabled: Story = { args: { isDisabled: true } };

export const Open: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button'));
    await expect(within(document.body).getByRole('listbox')).toBeVisible();
  },
};
