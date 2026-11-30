import { TextAttributes } from '@opentui/core';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import { paint, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { Fragment } from 'react';

import type { NavigationRestore } from '../types/common';
import type { View } from '../types/view';
import type { Section } from './definition';
import { RAIL_ICON_WIDTH, RAIL_WIDTH } from './layout';
import type { sectionEntries } from './sections';

type RailProps = {
  groups: Section[][];
  selected: string;
  focused: boolean;
  iconsOnly: boolean;
};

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

const RailRule = () => {
  const hex = useHex();

  return <box flexShrink={0} height={1} marginLeft={2} border={['top']} borderColor={hex.border} />;
};

export const Rail = ({ groups, selected, focused, iconsOnly }: RailProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      width={iconsOnly ? RAIL_ICON_WIDTH : RAIL_WIDTH}
      paddingTop={1}
      paddingRight={2}
      border={['right']}
      borderColor={hex.border}
    >
      {groups.map((group, index) => (
        <Fragment key={group.map(({ id }) => id).join()}>
          {index > 0 && <RailRule />}
          <box flexDirection="column" flexShrink={0} gap={1}>
            {group.map((section) => (
              <RailRow
                key={section.id}
                section={section}
                selected={section.id === selected}
                focused={focused}
                iconsOnly={iconsOnly}
              />
            ))}
          </box>
        </Fragment>
      ))}
    </box>
  );
};

type SectionMenuProps = {
  sections: Section[];
  selected: string;
};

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
      spaced
      onBack={onBack}
      onSelect={(value, restore) => {
        const entry = entries[Number(value)];

        if (entry) onNavigate(entry.view, restore);
      }}
    />
  );
};
