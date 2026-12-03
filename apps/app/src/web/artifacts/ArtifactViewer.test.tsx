/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { act, screen } from '@testing-library/react';
import type { ArtifactSummary } from '@visor/shared/chats/artifacts';
import { renderComponent } from '@visor/testing/render.fixture';

import { setFold } from '~/web/preferences/layout';

import { ArtifactViewer } from './ArtifactViewer';

const artifact = (id: string, title: string): ArtifactSummary => ({
  id,
  title,
  kind: 'markdown',
  versions: [1],
  updatedAt: '2026-10-21T00:00:00.000Z',
  bytes: 120,
});

const TAKES = artifact('takes', 'Chamber cards: three takes');
const FLOW = artifact('flow', 'Checkout flow');

const renderViewer = (artifacts: ArtifactSummary[]) =>
  renderComponent(
    <ArtifactViewer
      ticketKey="PROJ-1"
      artifacts={artifacts}
      selected={{ id: 'takes' }}
      onSelect={() => {}}
      onClose={() => {}}
    />,
    { handleRequest: () => new Response('# Takes', { status: 200 }) },
  );

const dialog = () => screen.getByRole('dialog', { name: TAKES.title });
const list = () => screen.queryByRole('navigation', { name: 'Artifacts' });

afterEach(() => setFold('sidebarCollapsed', false));

it('shows no list for a single artifact, which takes the width', () => {
  renderViewer([TAKES]);

  expect(list()).toBeNull();
  expect(dialog().classList.contains('artifact-dialog-full')).toBe(true);
});

it('lists two or more artifacts beside the one open', () => {
  renderViewer([TAKES, FLOW]);

  expect(list()).not.toBeNull();
  expect(screen.getByRole('option', { name: FLOW.title })).toBeDefined();
  expect(dialog().classList.contains('artifact-dialog-full')).toBe(false);
});

it('folds the list with the sidebar and brings it back with it', () => {
  setFold('sidebarCollapsed', true);
  renderViewer([TAKES, FLOW]);

  expect(list()).toBeNull();
  expect(dialog().classList.contains('artifact-dialog-full')).toBe(true);

  act(() => setFold('sidebarCollapsed', false));

  expect(list()).not.toBeNull();
  expect(dialog().classList.contains('artifact-dialog-full')).toBe(false);
});
