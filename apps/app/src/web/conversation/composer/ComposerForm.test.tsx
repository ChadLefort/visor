/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { fireEvent, screen } from '@testing-library/react';
import { restoreAfterTest } from '@visor/testing/render.fixture';
import { PHONE_QUERY } from '@visor/ui/responsive/breakpoints';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { ComposerForm } from './ComposerForm';

const onPhone = () => {
  const before = window.matchMedia;

  window.matchMedia = (query: string) =>
    ({
      matches: query === PHONE_QUERY,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList;

  restoreAfterTest(() => {
    window.matchMedia = before;
  });
};

const open = (content = '', chips?: React.ReactNode) =>
  renderWebComponent(
    <ComposerForm
      content={content}
      chips={chips}
      onChange={() => {}}
      onSubmit={(event) => event.preventDefault()}
      authenticated
      pending={false}
      sendDisabled={!content}
    >
      <button type="button">Opus 5.5 high</button>
    </ComposerForm>,
  );

const wrap = () => document.querySelector('.composer-wrap');

const row = () => document.querySelector<HTMLElement>('.composer-row');

test('on a phone it rests slim, with its chips in the row beside + rather than over the field', async () => {
  onPhone();
  await open();

  expect(wrap()?.hasAttribute('data-compact')).toBe(true);
  expect(wrap()?.hasAttribute('data-typing')).toBe(false);

  const chips = screen.getByRole('group', { name: 'Message settings' });

  expect(chips.parentElement).toBe(row());
  expect(row()?.contains(screen.getByRole('button', { name: 'Opus 5.5 high' }))).toBe(true);
});

test("on a phone a new chat's links lead the chips, ahead of the model", async () => {
  onPhone();
  await open('', <button type="button">TEST-431</button>);

  const [first, second] = screen
    .getByRole('group', { name: 'Message settings' })
    .querySelectorAll('button');

  expect(first?.textContent).toBe('TEST-431');
  expect(second?.textContent).toBe('Opus 5.5 high');
});

test('on a phone a press in the composer opens it out', async () => {
  onPhone();
  await open();

  fireEvent.click(row() ?? document.body);

  expect(wrap()?.hasAttribute('data-typing')).toBe(true);
});

test('on a phone a draft keeps it open', async () => {
  onPhone();
  await open('Ship it');

  expect(wrap()?.hasAttribute('data-typing')).toBe(true);
});

test('wider, the chips stay in the toolbar and nothing is compact', async () => {
  await open();

  expect(wrap()?.hasAttribute('data-compact')).toBe(false);
  expect(screen.queryByRole('group', { name: 'Message settings' })).toBeNull();
  expect(
    document
      .querySelector('.composer-toolbar')
      ?.contains(screen.getByRole('button', { name: 'Opus 5.5 high' })),
  ).toBe(true);
});
