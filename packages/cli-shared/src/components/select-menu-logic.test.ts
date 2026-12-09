import { describe, expect, it, mock } from 'bun:test';

import { runSelectMenuAction } from '@visor/cli-shared/components/select-menu-logic';

describe('runSelectMenuAction', () => {
  const makeOptions = () => ({
    focusIndex: 1,
    total: 3,
    itemValue: 'selected',
    focusNext: mock(),
    focusPrev: mock(),
    focusFirst: mock(),
    focusLast: mock(),
    onSelect: mock(),
    onBack: mock(),
  });

  it('selects the current item with its restore state, and goes back through onBack', () => {
    const options = makeOptions();

    runSelectMenuAction('select', options);
    runSelectMenuAction('back', options);

    expect(options.onSelect).toHaveBeenCalledTimes(1);
    expect(options.onSelect).toHaveBeenCalledWith('selected', { kind: 'index', index: 1 });
    expect(options.onBack).toHaveBeenCalledTimes(1);
  });

  it('does not select when there are no items', () => {
    const options = { ...makeOptions(), total: 0, itemValue: undefined };

    runSelectMenuAction('select', options);

    expect(options.onSelect).not.toHaveBeenCalled();
  });
});
