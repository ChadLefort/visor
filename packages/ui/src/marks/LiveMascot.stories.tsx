import type { Meta, StoryObj } from '@storybook/react-vite';

import { LiveMascot } from './LiveMascot';
import { MascotHero } from './MascotHero';

const meta = {
  title: 'Content/LiveMascot',
  component: LiveMascot,
  args: { size: 128 },
} satisfies Meta<typeof LiveMascot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Idle: Story = { args: { state: 'idle' } };

export const Listening: Story = { args: { state: 'listening', level: 0.6 } };

export const Thinking: Story = { args: { state: 'thinking' } };

export const Speaking: Story = { args: { state: 'speaking', level: 0.8 } };

export const Failed: Story = { name: 'Error', args: { state: 'error' } };

export const Home: Story = {
  render: () => (
    <div style={{ display: 'grid', width: 228, height: 228, margin: 128 }}>
      <MascotHero />
    </div>
  ),
};

export const Perked: Story = {
  render: () => (
    <div style={{ display: 'grid', width: 228, height: 228, margin: 128 }}>
      <MascotHero perked />
    </div>
  ),
};
