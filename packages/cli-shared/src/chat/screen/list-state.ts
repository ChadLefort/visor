export type ListState = {
  picked: readonly string[];
  foldedGroups: readonly string[];
  allNeeds: boolean;
  setPicked: (picked: readonly string[]) => void;
  togglePicked: (key: string) => void;
  foldGroup: (id: string, folded: boolean) => void;
  toggleAllNeeds: () => void;
};

type SetList = (change: (state: ListState) => Partial<ListState>) => void;

const without = (all: readonly string[], one: string) => all.filter((each) => each !== one);

export const createList = (set: SetList): ListState => ({
  picked: [],
  foldedGroups: [],
  allNeeds: false,
  setPicked: (picked) => set(() => ({ picked })),
  togglePicked: (key) =>
    set(({ picked }) => ({
      picked: picked.includes(key) ? without(picked, key) : [...picked, key],
    })),
  foldGroup: (id, folded) =>
    set(({ foldedGroups }) => ({
      foldedGroups: [...without(foldedGroups, id), ...(folded ? [id] : [])],
    })),
  toggleAllNeeds: () => set(({ allNeeds }) => ({ allNeeds: !allNeeds })),
});
