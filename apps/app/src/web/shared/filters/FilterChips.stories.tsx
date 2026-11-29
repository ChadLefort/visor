import type { Meta, StoryObj } from '@storybook/react-vite';
import { AlertCircle, CheckCircle2, Clock, GitPullRequest } from 'lucide-react';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { FilterChips } from './FilterChips';
import { FilterMenu } from './FilterMenu';
import type { MenuOption } from './FilterMenu';
import type { FilterOption } from './filters';
import { PageSearch } from './PageSearch';

const TICKET_OPTIONS: FilterOption<'running' | 'approval' | 'blocked'>[] = [
  { id: 'running', label: 'Running', icon: Clock, count: 4 },
  { id: 'approval', label: 'Needs approval', icon: GitPullRequest, count: 2 },
  { id: 'blocked', label: 'Blocked', icon: AlertCircle, count: 1 },
];

const GROUPED_OPTIONS: MenuOption<'running' | 'blocked' | 'mine' | 'reviewed'>[] = [
  { id: 'running', label: 'Running', icon: Clock, count: 4, group: 'Status' },
  { id: 'blocked', label: 'Blocked', icon: AlertCircle, count: 1, group: 'Status' },
  { id: 'mine', label: 'Assigned to you', icon: CheckCircle2, count: 3, group: 'Owner' },
  { id: 'reviewed', label: 'Needs review', icon: GitPullRequest, count: 2, group: 'Owner' },
];

const meta = {
  title: 'Controls/FilterChips',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const MultiOptionChips: Story = {
  render: () => {
    const [selected, setSelected] = useState<('running' | 'approval' | 'blocked')[]>(['approval']);

    return (
      <FilterChips
        label="Filter runs"
        options={TICKET_OPTIONS}
        total={7}
        value={selected}
        onChange={setSelected}
      />
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('button', { name: /Filter runs/ }));

    const menu = await within(document.body).findByRole('menu', { name: /Filter runs/ });

    await userEvent.click(within(menu).getByRole('menuitemcheckbox', { name: /Blocked/ }));
    await expect(within(menu).getByRole('menuitemcheckbox', { name: /Blocked/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  },
};

export const GroupedFilterMenu: Story = {
  render: () => {
    const [selected, setSelected] = useState<('running' | 'blocked' | 'mine' | 'reviewed')[]>([]);

    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
        <FilterMenu
          label="Filter pull requests"
          options={GROUPED_OPTIONS}
          value={selected}
          onChange={setSelected}
        />
        <FilterMenu
          label="Compact filters"
          options={GROUPED_OPTIONS}
          value={selected}
          onChange={setSelected}
          iconOnly
        />
      </div>
    );
  },
};

export const PageSearchBar: Story = {
  render: () => {
    const [query, setQuery] = useState('');

    return (
      <PageSearch
        label="Filter tickets"
        placeholder="Filter by key or title"
        value={query}
        onChange={setQuery}
        onClear={() => setQuery('')}
      />
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('button', { name: 'Filter tickets' }));

    const input = await canvas.findByRole('searchbox', { name: 'Filter tickets' });

    await userEvent.type(input, 'PROJ-1042');
    await expect(input).toHaveValue('PROJ-1042');
  },
};
