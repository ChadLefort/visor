import type { Section } from '@visor/cli-shared/app/definition';
import { rootView } from '@visor/cli-shared/app/sections';
import type { View } from '@visor/cli-shared/app/view';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { hintsOf } from '@visor/cli-shared/navigation/moves';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { paint, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

export type KeysListProps = {
  moves: readonly PaneMove[];
  sections: readonly Section[];
  navigate: (view: View) => void;
  openGoTo?: () => void;
};

export const KeysList = ({ moves, sections, navigate, openGoTo }: KeysListProps) => {
  const hex = useHex();
  const taken = new Set(['enter', ...sections.map(({ key }) => key)]);

  return (
    <Picker
      title="Keys"
      searchable={false}
      items={[
        ...hintsOf(moves).flatMap(({ key, label, run }) =>
          run
            ? {
                id: `move ${key}`,
                label,
                group: 'On this page',
                run,
                ...(taken.has(key) ? { detail: key } : { key }),
              }
            : [],
        ),
        ...sections.map((section) => ({
          id: section.id,
          label: section.label,
          mark: <span fg={paint(hex, section.iconColor)}>{section.icon}</span>,
          key: section.key,
          group: 'Go to',
          run: () => navigate(rootView(section)),
        })),
        ...(openGoTo
          ? [
              {
                id: 'go to',
                label: 'Anything, by name',
                mark: <span fg={hex.muted}>{icons.search}</span>,
                key: 'ctrl+p',
                group: 'Go to',
                run: openGoTo,
              },
            ]
          : []),
      ]}
      empty=""
    />
  );
};
