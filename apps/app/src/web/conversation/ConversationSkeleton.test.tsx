/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen } from '@testing-library/react';
import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { ConversationSkeleton, MessagesSkeleton } from './ConversationSkeleton';

const skeletonSides = (root: Element) =>
  [...root.querySelectorAll('[data-skeleton-role]')].map((node) =>
    node.getAttribute('data-skeleton-role'),
  );

test('MessagesSkeleton fills the pane with alternating sides, tool rows and picture boxes', async () => {
  await renderWebComponent(<MessagesSkeleton label="Loading the conversation" />, {
    dashboard: {
      ...dashboard,
      appearance: { ...DEFAULT_APPEARANCE, messageSides: true },
    },
  });

  const status = screen.getByRole('status', { name: 'Loading the conversation' });
  const sides = skeletonSides(status);

  expect(status.hasAttribute('data-messages-skeleton')).toBe(true);
  expect(status.hasAttribute('data-message-sides')).toBe(true);
  expect(sides.length).toBeGreaterThanOrEqual(8);
  expect(sides.every((side, index) => index === 0 || side !== sides[index - 1])).toBe(true);
  expect(status.querySelectorAll('[data-skeleton-tool]').length).toBeGreaterThan(0);
  expect(status.querySelectorAll('.message-skeleton-picture').length).toBeGreaterThan(0);
});

test('ConversationSkeleton fills the transcript pane and omits details when disabled', async () => {
  const { container } = await renderWebComponent(
    <ConversationSkeleton label="Opening the side chat" chat details={false} />,
  );

  const panel = screen.getByRole('status', { name: 'Opening the side chat' });
  const messages = panel.querySelector('[data-messages-skeleton]');

  expect(messages).not.toBeNull();
  expect(skeletonSides(panel).length).toBeGreaterThanOrEqual(8);
  expect(container.querySelector('.desktop-run-details')).toBeNull();
});
