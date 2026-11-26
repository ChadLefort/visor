import type { Meta, StoryObj } from '@storybook/react-vite';
import { Check, ChevronDown } from 'lucide-react';
import {
  FieldError,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
} from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from './controls';

const BOARDS = [
  { id: 'visor', name: 'Visor core', detail: 'VSR' },
  { id: 'mobile', name: 'iPhone & Wall Frame', detail: 'MOB' },
  { id: 'infra', name: 'Local Backend & CLI', detail: 'INF' },
] as const;

const meta = {
  title: 'Controls/Select',
  component: Select,
  args: { className: 'field', defaultSelectedKey: 'auto' },
  render: (args) => (
    <Select {...args}>
      <Label>Workflow mode</Label>
      <Button className="select-trigger">
        <SelectValue />
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <FieldError>Choose a workflow mode.</FieldError>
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

export const Placeholder: Story = {
  args: { defaultSelectedKey: undefined, placeholder: 'Choose a mode' },
};

export const Invalid: Story = {
  args: { defaultSelectedKey: undefined, placeholder: 'Choose a mode', isInvalid: true },
};

export const Disabled: Story = { args: { isDisabled: true } };

export const Open: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button'));
    await expect(within(document.body).getByRole('listbox')).toBeVisible();
  },
};

export const WithOptionDetails: Story = {
  render: () => (
    <Select className="field" defaultSelectedKey="visor">
      <Label>Jira board</Label>
      <Button className="select-trigger">
        <SelectValue />
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="popover">
        <ListBox>
          {BOARDS.map((board) => (
            <ListBoxItem key={board.id} id={board.id} textValue={board.name}>
              {({ isSelected }) => (
                <>
                  <span className="option-label">{board.name}</span>
                  <span className="option-detail">{board.detail}</span>
                  {isSelected && <Check size={16} aria-hidden="true" />}
                </>
              )}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button'));
    await expect(within(document.body).getByRole('listbox')).toBeVisible();
  },
};
