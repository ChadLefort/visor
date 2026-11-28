import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  title: 'Content/Badge',
  args: { tone: '', label: 'PROJ-1234' },
  render: ({ tone, label }) => <span className={`badge ${tone}`}>{label}</span>,
} satisfies Meta<{ tone: string; label: string }>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Neutral: Story = {};
export const Accent: Story = { args: { tone: 'badge-accent', label: 'Running' } };
export const Warning: Story = { args: { tone: 'badge-warning', label: 'Needs you' } };
export const Danger: Story = { args: { tone: 'badge-danger', label: 'Blocked' } };
