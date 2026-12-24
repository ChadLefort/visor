import { TextAttributes } from '@opentui/core';
import { Hints } from '@visor/cli-shared/components/Hints';
import { press } from '@visor/cli-shared/components/press';
import { paint, useHex } from '@visor/cli-shared/theme/colors';
import { useHover } from '@visor/cli-shared/theme/useHover';
import { Fragment } from 'react';

import type { Section } from './definition';
import { RAIL_ICON_WIDTH, RAIL_WIDTH } from './layout';

type RailProps = {
  groups: Section[][];
  selected: string;
  focused: boolean;
  iconsOnly: boolean;
  onOpen: (section: Section) => void;
};

type RailRowProps = {
  section: Section;
  selected: boolean;
  focused: boolean;
  iconsOnly: boolean;
  onOpen: () => void;
};

const RailRow = ({ section, selected, focused, iconsOnly, onOpen }: RailRowProps) => {
  const hex = useHex();
  const { fill, ...hover } = useHover();
  const lit = selected && focused;
  const quiet = selected ? hex.muted : hex.secondary;
  const label = section.labelColor ? paint(hex, section.labelColor) : quiet;

  return (
    <box
      flexDirection="row"
      gap={1}
      backgroundColor={lit ? hex.focusBg : fill}
      onMouseUp={press(onOpen)}
      {...hover}
    >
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
          fg={lit ? hex.primary : label}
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

export const Rail = ({ groups, selected, focused, iconsOnly, onOpen }: RailProps) => {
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
                onOpen={() => onOpen(section)}
              />
            ))}
          </box>
        </Fragment>
      ))}
    </box>
  );
};

type SectionRowProps = { section: Section; selected: boolean; onOpen: () => void };

const SectionRow = ({ section, selected, onOpen }: SectionRowProps) => {
  const hex = useHex();
  const { fill, ...hover } = useHover();

  return (
    <box
      flexDirection="row"
      gap={2}
      paddingX={1}
      backgroundColor={selected ? hex.focusBg : fill}
      onMouseUp={press(onOpen)}
      {...hover}
    >
      <text flexShrink={0} fg={paint(hex, section.iconColor)}>
        {section.icon}
      </text>
      <text
        flexShrink={0}
        width={10}
        wrapMode="none"
        fg={selected ? hex.primary : hex.secondary}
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
};

type SectionMenuProps = Pick<RailProps, 'selected' | 'onOpen'> & {
  sections: Section[];
  width: number;
  openKeys: () => void;
  exit: () => void;
};

export const SectionMenu = (props: SectionMenuProps) => {
  const { sections, selected, width, onOpen, openKeys, exit } = props;

  return (
    <box flexDirection="column" flexGrow={1} paddingTop={1}>
      {sections.map((section) => (
        <SectionRow
          key={section.id}
          section={section}
          selected={section.id === selected}
          onOpen={() => onOpen(section)}
        />
      ))}
      <box flexGrow={1} />
      <Hints
        hints={[
          { key: 'j/k', label: 'Move' },
          { key: 'enter', label: 'Open' },
          { key: 'space', label: 'Keys', run: openKeys },
          { key: 'q', label: 'Quit', run: exit },
        ]}
        width={width}
      />
    </box>
  );
};
