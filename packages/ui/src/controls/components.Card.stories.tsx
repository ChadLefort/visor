import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from 'react-aria-components';

const meta = {
  title: 'Content/Card',
  args: { title: 'Visor', description: 'Local development dashboard' },
  render: ({ title, description }) => (
    <section className="card story-card" aria-label={title}>
      <h2>{title}</h2>
      <p>{description}</p>
      <Button className="button">Open project</Button>
    </section>
  ),
} satisfies Meta<{ title: string; description: string }>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Project: Story = {};

export const SettingsSection: Story = {
  args: { title: 'Workflow', description: 'Choose when the agent pauses for your approval.' },
};
