/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, fireEvent, screen, waitFor } from '@testing-library/react';

import { claudeSnapshot, latestStream, openTerminalChat } from './terminal-chat.fixture';

test('renders single-select question prompts for tui-menu and prompt modes and sends encoded keystrokes', async () => {
  const inputs = await openTerminalChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        question: {
          id: 'q-menu',
          submitMode: 'tui-menu',
          questions: [
            {
              header: 'Database',
              question: 'Which database should we use?',
              options: [
                { label: 'SQLite', description: 'Local file' },
                { label: 'Postgres', description: 'Remote server' },
              ],
            },
          ],
        },
        revision: 1,
      }),
    );
  });

  await screen.findByText('Which database should we use?');
  expect(screen.queryByText(/needs input in terminal/i)).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Message Claude Code' })).toBeNull();

  fireEvent.click(screen.getByRole('option', { name: /Postgres/i }));
  await waitFor(() => expect(inputs).toEqual(['down', 'enter']));

  inputs.length = 0;

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        question: {
          id: 'q-prompt',
          submitMode: 'prompt',
          questions: [
            {
              question: 'Pick a package manager',
              options: [{ label: 'Bun' }, { label: 'pnpm' }],
            },
          ],
        },
        revision: 2,
      }),
    );
  });

  const heading = await screen.findByText('Pick a package manager');

  fireEvent.keyDown(heading, { key: '1' });
  await waitFor(() => expect(inputs).toEqual(['paste:Bun', 'enter']));
});

test('toggles multi-select question checkboxes, steps through multi-question prompts, and submits encoded steps', async () => {
  const inputs = await openTerminalChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        question: {
          id: 'q-multi',
          submitMode: 'tui-menu',
          questions: [
            {
              header: 'Checks',
              question: 'Select checks to run',
              multiSelect: true,
              options: [{ label: 'Lint' }, { label: 'Types' }, { label: 'Unit tests' }],
            },
            {
              header: 'Notes',
              question: 'Any extra instruction?',
              options: [{ label: 'None' }],
            },
          ],
        },
        revision: 1,
      }),
    );
  });

  await screen.findByText('Question 1 of 2');
  expect(screen.getByText('Checks')).toBeTruthy();

  fireEvent.click(screen.getByRole('checkbox', { name: /Lint/i }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Unit tests/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));

  await screen.findByText('Question 2 of 2');

  const customInput = screen.getByRole('textbox', { name: 'Your own answer' });

  fireEvent.change(customInput, { target: { value: 'Skip slow tests' } });
  fireEvent.submit(customInput.closest('form')!);

  await waitFor(() =>
    expect(inputs).toEqual([
      'space',
      'down',
      'down',
      'space',
      'down',
      'down',
      'enter',
      'down',
      'paste:Skip slow tests',
      'enter',
      'enter',
    ]),
  );
});
