import { TextAttributes } from '@opentui/core';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import { paint, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import type { NavigationRestore } from '../types/common';
import type { View } from '../types/view';
import type { Section } from './definition';
import { RAIL_ICON_WIDTH, RAIL_WIDTH } from './layout';
import type { sectionEntries } from './sections';

type RailProps = {
  sections: Section[];
  selected: string;
  focused: boolean;
  iconsOnly: boolean;
};

// Where keys go, the selected section is lit in the accent; while the pane has them it keeps only
// a faint marker, like an inactive window's cursor line.
const RailRow = ({
  section,
  selected,
  focused,
  iconsOnly,
}: {
  section: Section;
  selected: boolean;
  focused: boolean;
  iconsOnly: boolean;
}) => {
  const hex = useHex();

  const lit = selected && focused;

  return (
    <box flexDirection="row" gap={1} backgroundColor={lit ? hex.focusBg : undefined}>
      <text flexShrink={0} fg={hex.border}>
        {selected && !focused ? '▎' : ' '}
      </text>
      <text flexShrink={0} width={2} fg={paint(hex, section.iconColor)}>
        {section.icon}
      </text>
      {!iconsOnly && (
        <text
          flexGrow={1}
          wrapMode="none"
          fg={lit ? hex.primary : selected ? hex.muted : hex.secondary}
          attributes={lit ? TextAttributes.BOLD : undefined}
        >
          {section.label}
        </text>
      )}
      {!iconsOnly && (
        <text flexShrink={0} fg={hex.muted}>
          {section.key}
        </text>
      )}
    </box>
  );
};

/** The sections down the left of the pane, with a faint line beside them. */
export const Rail = ({ sections, selected, focused, iconsOnly }: RailProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      width={iconsOnly ? RAIL_ICON_WIDTH : RAIL_WIDTH}
      paddingTop={1}
      paddingRight={1}
      border={['right']}
      borderColor={hex.border}
    >
      {sections.map((section) => (
        <RailRow
          key={section.id}
          section={section}
          selected={section.id === selected}
          focused={focused}
          iconsOnly={iconsOnly}
        />
      ))}
    </box>
  );
};

type SectionMenuProps = {
  sections: Section[];
  selected: string;
};

/** The rail as a plain menu for a small terminal, with what each section holds and its key. */
export const SectionMenu = ({ sections, selected }: SectionMenuProps) => {
  const hex = useHex();

  return (
    <box flexDirection="column" flexGrow={1} paddingTop={1}>
      {sections.map((section) => {
        const active = section.id === selected;

        return (
          <box key={section.id} flexDirection="row" gap={2}>
            <text flexShrink={0} fg={hex.primary} attributes={TextAttributes.BOLD}>
              {active ? icons.arrow : ' '}
            </text>
            <text flexShrink={0} fg={paint(hex, section.iconColor)}>
              {section.icon}
            </text>
            <text
              flexShrink={0}
              width={10}
              wrapMode="none"
              fg={active ? hex.primary : hex.secondary}
              attributes={TextAttributes.BOLD}
            >
              {section.label}
            </text>
            <text flexGrow={1} fg={hex.muted} wrapMode="none" truncate>
              {section.hint}
            </text>
            <text flexShrink={0} fg={hex.warn}>
              {section.key}
            </text>
          </box>
        );
      })}
      <box flexGrow={1} />
      <KeyHint
        hints={[
          { key: 'j/k', label: 'Move' },
          { key: 'enter', label: 'Open' },
          { key: 'space', label: 'Keys' },
          { key: 'q', label: 'Quit' },
        ]}
      />
    </box>
  );
};

type SectionEntriesProps = {
  entries: ReturnType<typeof sectionEntries>;
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

/** A section that's a menu, such as Worktrees: its entries in the pane. */
export const SectionEntries = ({
  entries,
  onNavigate,
  onBack,
  initialRestore,
}: SectionEntriesProps) => {
  const hex = useHex();

  return (
    <SelectMenu
      items={entries.map(({ label, icon, iconColor }, index) => ({
        label,
        icon,
        iconColor: paint(hex, iconColor),
        value: String(index),
      }))}
      initialRestore={initialRestore}
      onBack={onBack}
      onSelect={(value, restore) => {
        const entry = entries[Number(value)];

        if (entry) onNavigate(entry.view, restore);
      }}
    />
  );
};
