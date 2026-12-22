import { useChatStore } from '../screen/store';

export const useRowLeft = (ids: readonly string[]) => {
  const store = useChatStore();

  return (row: string) => {
    const { selected, select } = store.getState();
    const at = ids.indexOf(row);
    const beside = ids[at + 1] ?? ids[at - 1];

    if (beside && selected.dock === row) select('dock', beside);
  };
};
