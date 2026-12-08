import type { Meta, StoryObj } from '@storybook/react-vite';
import { Search, X } from 'lucide-react';
import { useState } from 'react';
import { Button, SearchField } from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

import { Input } from './controls';

type DemoProps = {
  initial?: string;
  placeholder?: string;
  isDisabled?: boolean;
};

const ControlledSearch = ({
  initial = '',
  placeholder = 'Filter projects',
  isDisabled,
}: DemoProps) => {
  const [value, setValue] = useState(initial);

  return (
    <SearchField
      className="search-field search-field-inline"
      aria-label="Filter projects"
      value={value}
      onChange={setValue}
      isDisabled={isDisabled}
    >
      <Search size={16} aria-hidden="true" />
      <Input noPasswordManager placeholder={placeholder} />
      {value && (
        <Button slot="clear" className="icon-button" aria-label="Clear search">
          <X size={14} aria-hidden="true" />
        </Button>
      )}
    </SearchField>
  );
};

const meta = {
  title: 'Controls/SearchField',
  component: ControlledSearch,
} satisfies Meta<typeof ControlledSearch>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const Filled: Story = {
  args: { initial: 'visor-ui' },
};

export const ClearButton: Story = {
  args: { initial: 'visor-ui' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('searchbox', { name: 'Filter projects' });

    await expect(input).toHaveValue('visor-ui');
    await userEvent.click(canvas.getByRole('button', { name: 'Clear search' }));
    await expect(input).toHaveValue('');
  },
};
