/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { InlineMention } from './InlineMention';

it("shows a workflow mention by the workflow's name", () => {
  renderComponent(
    <InlineMention
      mention={{ kind: 'workflow', workflow: { id: 'research-only', name: 'Research only' } }}
    />,
  );

  expect(screen.getByTitle('Research only, a workflow').textContent).toBe('Research only');
});

it('shows a council mention as a council by its name', () => {
  renderComponent(<InlineMention mention={{ kind: 'council', council: { name: 'co-review' } }} />);

  expect(screen.getByTitle('co-review, a council').textContent).toBe('Council · co-review');
});
