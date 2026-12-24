/** @vitest-environment happy-dom */
import { expect, mock, test } from 'bun:test';

import { renderComponent } from '@visor/testing/render.fixture';
import { UiPreferencesContext } from '@visor/ui/preferences/context';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { FC } from 'react';

import { useSplitKeys } from './useSplitKeys';

type Moves = Pick<Parameters<typeof useSplitKeys>[0], 'moveTo' | 'movePane'>;

const Editor: FC<Moves> = ({ moveTo, movePane }) => {
  const onKeyDownCapture = useSplitKeys({
    split: { direction: 'right' } as never,
    moveTo,
    movePane,
    focusTree: () => {},
    focusCode: () => {},
  });

  return (
    <section onKeyDownCapture={onKeyDownCapture}>
      <div data-pane="second" data-file-editor {...{ [VIM.editor]: 'normal' }}>
        <div className="cm-content" data-testid="code" tabIndex={-1} />
      </div>
    </section>
  );
};

const press = async (moves: Moves) => {
  const { user, getByTestId } = renderComponent(
    <UiPreferencesContext value={{ vim: true, pets: true, setVim: () => {} }}>
      <Editor {...moves} />
    </UiPreferencesContext>,
  );

  getByTestId('code').focus();
  await user.keyboard('{Control>}w{/Control}h');
};

test('Ctrl-W h moves between the editor’s own panes in a browser', async () => {
  const moveTo = mock();

  await press({ moveTo });
  expect(moveTo.mock.calls).toEqual([['first']]);
});

test('inside the Mac app Ctrl-W h is the app’s to answer', async () => {
  const moveTo = mock();
  const movePane = mock();

  await press({ moveTo, movePane });
  expect(movePane.mock.calls).toEqual([['nav.pane-left']]);
  expect(moveTo.mock.calls).toEqual([]);
});
