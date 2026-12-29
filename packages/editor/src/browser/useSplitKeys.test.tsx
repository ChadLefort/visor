/** @vitest-environment happy-dom */
import { expect, mock, test } from 'bun:test';

import { renderComponent } from '@visor/testing/render.fixture';
import { UiPreferencesContext } from '@visor/ui/preferences/context';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { FC } from 'react';

import { useSplitKeys } from './useSplitKeys';

type Keys = Parameters<typeof useSplitKeys>[0];

type Moves = Pick<Keys, 'moveTo' | 'movePane'> & Partial<Pick<Keys, 'leave'>>;

const Editor: FC<Moves> = ({ moveTo, movePane, leave = () => false }) => {
  const onKeyDownCapture = useSplitKeys({
    split: { direction: 'right' } as never,
    moveTo,
    movePane,
    leave,
  });

  return (
    <section onKeyDownCapture={onKeyDownCapture}>
      <div data-pane="second" data-file-editor {...{ [VIM.editor]: 'normal' }}>
        <div className="cm-content" data-testid="code" tabIndex={-1} />
        <div data-terminal-pane>
          <div data-testid="shell" tabIndex={-1} />
        </div>
      </div>
    </section>
  );
};

const press = async (moves: Moves, from = 'code', keys = '{Control>}w{/Control}h') => {
  const { user, getByTestId } = renderComponent(
    <UiPreferencesContext value={{ vim: true, pets: true, setVim: () => {} }}>
      <Editor {...moves} />
    </UiPreferencesContext>,
  );

  getByTestId(from).focus();
  await user.keyboard(keys);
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

test('a shell at the split’s edge leaves for what is beside the editor', async () => {
  const moveTo = mock();
  const leave = mock(() => true);

  await press({ moveTo, leave }, 'shell', '{Control>}hl{/Control}');
  expect(moveTo.mock.calls).toEqual([['first']]);
  expect(leave.mock.calls).toEqual([[expect.anything(), 'right']] as never);
});
