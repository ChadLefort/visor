import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { ErrorNotice } from './ErrorNotice';

const meta = {
  title: 'Content/ErrorNotice',
  component: ErrorNotice,
  decorators: [
    (Story) => (
      <div className="card story-card">
        <Story />
      </div>
    ),
  ],
  args: {
    children: 'Could not reach the local backend. Your draft stays in this window.',
  },
} satisfies Meta<typeof ErrorNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithRetry: Story = {
  render: (args) => {
    const [attempts, setAttempts] = useState(0);

    return (
      <>
        <ErrorNotice {...args} retry={() => setAttempts((count) => count + 1)} />
        {attempts > 0 && <p role="status">Retried {attempts} time.</p>}
      </>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const retry = canvas.getByRole('button', { name: /Try again/ });

    await userEvent.click(retry);
    await userEvent.unhover(retry);
    await expect(canvas.getByRole('status')).toHaveTextContent('Retried 1 time.');
  },
};
