import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChevronRight } from 'lucide-react';
import { Disclosure, DisclosurePanel, Heading } from 'react-aria-components';
import { expect, userEvent, within } from 'storybook/test';

import { Button } from './controls';

const meta = {
  title: 'Controls/Disclosure',
  component: Disclosure,
  render: (args) => (
    <Disclosure {...args}>
      {({ isExpanded }) => (
        <>
          <Heading level={3} style={{ margin: 0 }}>
            <Button
              slot="trigger"
              className="button button-quiet"
              style={{ paddingInline: 'var(--space-2)' }}
            >
              <ChevronRight
                size={15}
                aria-hidden="true"
                style={{
                  transform: isExpanded ? 'rotate(90deg)' : undefined,
                  transition: 'transform 120ms',
                }}
              />
              Validation output
            </Button>
          </Heading>
          <DisclosurePanel>
            <p style={{ margin: 'var(--space-2) 0 0 var(--space-6)', color: 'var(--muted)' }}>
              Typecheck, lint and 48 affected tests passed in 6.4s.
            </p>
          </DisclosurePanel>
        </>
      )}
    </Disclosure>
  ),
} satisfies Meta<typeof Disclosure>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Collapsed: Story = {};

export const Expanded: Story = {
  args: { defaultExpanded: true },
};

export const Toggle: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Validation output' });

    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(
      canvas.getByText('Typecheck, lint and 48 affected tests passed in 6.4s.'),
    ).toBeVisible();
  },
};
