/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { WorkflowNote } from './SendNotes';

it('says what the workflow the message named did', () => {
  const note = (outcome: 'switched' | 'started' | 'kept' | 'needs-project') => {
    const { unmount } = renderComponent(
      <WorkflowNote workflow={{ id: 'research-only', name: 'Research only', outcome }} />,
    );

    const text = screen.getByRole('paragraph').textContent;

    unmount();

    return text;
  };

  expect(note('switched')).toBe('Now follows Research only');
  expect(note('started')).toBe('Now follows Research only');
  expect(note('kept')).toBe('Its workflow can no longer change');
  expect(note('needs-project')).toBe('Research only needs a project here');
});
