/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { QuestionPrompt } from './QuestionPrompt';

it('numbers the options and ends with a field for another answer', () => {
  renderComponent(
    <QuestionPrompt
      ticketKey="PROJ-1"
      question={{
        id: 'ask',
        question: 'Which database?',
        options: [{ label: 'SQLite', description: 'Local file' }, { label: 'Postgres' }],
      }}
    />,
  );

  const options = screen.getByRole('listbox', { name: 'Which database?' });
  const other = screen.getByRole('textbox', { name: 'Your own answer' });

  expect(
    [...options.querySelectorAll('[role="option"]')].map((option) => option.textContent),
  ).toEqual(['1SQLiteLocal file', '2Postgres']);
  // The field for another answer takes the next number.
  expect(other.closest('form')?.textContent).toStartWith('3');
  expect(other).toMatchObject({ placeholder: 'Something else…' });
});
