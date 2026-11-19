/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { review } from '@/web/shared/review/store';

import { ReviewChips } from './ReviewChips';

test('a pending review chip and its tooltip show the owner note, not the code', () => {
  // The test setup resets the store after the test.
  review.setState({
    drafts: {
      'PROJ-7': {
        note: '',
        comments: [
          {
            id: 'c1',
            path: 'src/app.ts',
            line: 4,
            text: 'const excerpt = true;',
            note: 'Please keep the guard',
          },
        ],
      },
    },
  });
  renderComponent(<ReviewChips ticketKey="PROJ-7" />);

  const chips = screen.getByRole('list', { name: 'Review comments' });
  const chip = screen.getByText('app.ts:4 · Please keep the guard');

  expect(chip.closest('[title]')?.getAttribute('title')).toBe(
    'src/app.ts:4\nPlease keep the guard',
  );
  expect(chips.textContent).not.toContain('const excerpt = true;');
  expect(screen.getByRole('button', { name: 'Remove the comment on src/app.ts:4' })).toBeTruthy();
});
