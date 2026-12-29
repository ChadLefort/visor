/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import type { Message } from '@visor/shared/chats/transcript';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { TimelineItems } from '../TimelineItems';

const messages: Message[] = [
  { id: 'asked', role: 'user', text: 'Write the briefing.', reportOnly: true },
  { id: 'thought', role: 'assistant', text: 'Looking outside.' },
  { id: 'report', role: 'assistant', text: 'Dry and sunny.' },
];

it("shows a run's report, and its prompt and work once they're opened", async () => {
  const { user } = await renderWebComponent(
    <TimelineItems
      messages={messages}
      tools={[]}
      running={false}
      streaming={false}
      renderMessage={({ message }) => <p>{message.text}</p>}
    />,
  );

  expect(screen.getByText('Dry and sunny.')).toBeTruthy();
  expect(screen.queryByText('Write the briefing.')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Prompt and steps' }));
  expect(screen.getByText('Write the briefing.')).toBeTruthy();
  expect(screen.getByText('Looking outside.')).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'Prompt and steps' }));
  expect(screen.queryByText('Write the briefing.')).toBeNull();
});
