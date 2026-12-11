/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { renderToStaticMarkup } from 'react-dom/server';

import { ToolCallRow } from './ToolActivity';

const skillRead = (
  <ToolCallRow
    message={{
      id: 'read',
      role: 'tool',
      toolName: 'read',
      toolArguments: JSON.stringify({ path: 'skills/jira/SKILL.md' }),
      text: JSON.stringify([
        { type: 'text', text: '---\nname: jira-tickets\ndescription: Read Jira.\n---\n# Jira' },
      ]),
    }}
  />
);

// Run alone, as the suite runs each file, YAML hasn't loaded here yet. A static render can't wait
// for anything, so a row that suspended for it would throw rather than render.
it('shows a SKILL.md read as a plain read until YAML is here, then as the skill', async () => {
  const plain = renderToStaticMarkup(skillRead);

  expect(plain).toContain('SKILL.md');
  expect(plain).not.toContain('jira-tickets');

  const view = renderComponent(skillRead);

  await waitFor(() => {
    expect(view.container.textContent).toContain('jira-tickets');
  });

  const skill = renderToStaticMarkup(skillRead);

  expect(skill).toContain('jira-tickets');
  expect(skill).not.toContain('SKILL.md');
});
