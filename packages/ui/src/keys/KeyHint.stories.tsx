import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from 'react-aria-components';

import { chainLook, shortcutLook } from '../vim/key-looks';
import { WhichKey } from '../vim/WhichKey';
import { KeyCaption, KeyHint } from './KeyHint';

const meta = {
  title: 'Content/KeyHint',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const ShortcutHints: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 'var(--space-2)', maxWidth: 280 }}>
      {(
        [
          ['app.palette', 'Command palette'],
          ['app.find-files', 'Find files'],
          ['app.search-code', 'Search code'],
          ['app.sidebar', 'Toggle sidebar'],
          ['edit.save', 'Save form'],
        ] as const
      ).map(([action, label]) => (
        <div
          key={action}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 'var(--text-sm)',
          }}
        >
          <span>{label}</span>
          <KeyHint action={action} />
        </div>
      ))}
    </div>
  ),
};

export const Caption: Story = {
  render: () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
      <Button className="button button-primary">Save</Button>
      <KeyCaption action="edit.save" text="to save" />
    </div>
  ),
};

export const WhichKeyPanel: Story = {
  render: () => (
    <WhichKey
      entries={[
        { id: 'find', key: 'Space', label: 'Find files', look: shortcutLook('app.find-files') },
        { id: 'search', key: '/', label: 'Search code', look: shortcutLook('app.search-code') },
        { id: 'code', key: 'c', label: 'Code', look: chainLook('Code'), leads: true },
        { id: 'git', key: 'g', label: 'Git', look: chainLook('Git'), leads: true },
        { id: 'windows', key: 'w', label: 'Windows', look: chainLook('Windows'), leads: true },
      ]}
    />
  ),
};
