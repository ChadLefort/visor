import { TextAttributes } from '@opentui/core';
import { claimTab } from '@visor/cli-shared/app/focus';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useEffect, useState } from 'react';

import { RowList } from './RowList';
import type { PageRow } from './rows';
import { usePage, usePageStore } from './store';

const TEXT_WIDTH = 100;
const NBSP = '\u00A0';

export type Fact = { text: string; color?: string };

export type ItemLink = { label: string; text: string; run: () => void };

export const useTab = <Tab extends string>(id: string, tabs: readonly [Tab, ...Tab[]]) => {
  const { pick } = usePageStore().getState();
  const picked = usePage((state) => state.picks[`tab ${id}`]);
  const shown = tabs.find((tab) => tab === picked) ?? tabs[0];

  return { tabs, shown, show: (tab: string) => pick(`tab ${id}`, tab) };
};

type Tabs = { tabs: readonly string[]; shown: string; show: (tab: string) => void };

const Facts = ({ facts }: { facts: readonly Fact[] }) => {
  const hex = useHex();

  return (
    <text fg={hex.muted} wrapMode="word">
      {facts.map(({ text, color }, index) => (
        <span key={text} fg={color ?? hex.secondary}>
          {index > 0 && <span fg={hex.muted}>{' · '}</span>}
          {text.replaceAll(' ', NBSP)}
        </span>
      ))}
    </text>
  );
};

const LinkText = ({ label, text, run }: ItemLink) => {
  const hex = useHex();
  const [over, setOver] = useState(false);

  return (
    <text
      flexShrink={0}
      fg={hex.muted}
      onMouseUp={press(run)}
      onMouseOver={() => setOver(true)}
      onMouseOut={() => setOver(false)}
    >
      {`${label} `}
      <span fg={hex.blue} attributes={over ? TextAttributes.UNDERLINE : TextAttributes.NONE}>
        {text}
      </span>
    </text>
  );
};

const TabBar = ({ tabs, shown, show }: Tabs) => {
  const hex = useHex();

  return (
    <box flexDirection="row" gap={2} flexShrink={0} marginTop={1}>
      {tabs.map((tab) => (
        <text
          key={tab}
          fg={tab === shown ? hex.text : hex.muted}
          attributes={
            tab === shown ? TextAttributes.BOLD | TextAttributes.UNDERLINE : TextAttributes.NONE
          }
          onMouseUp={press(() => show(tab))}
        >
          {tab}
        </text>
      ))}
    </box>
  );
};

type ItemPaneProps = {
  id: string;
  title: string;
  note?: string;
  facts: readonly Fact[];
  links?: readonly ItemLink[];
  tabs: Tabs;
  rows: readonly PageRow[];
  acts: readonly PaneMove[];
};

export const ItemPane = (props: ItemPaneProps) => {
  const { id, title, note, facts, links = [], tabs, rows, acts } = props;
  const hex = useHex();
  const several = tabs.tabs.length > 1;

  const nextTab: PaneMove = {
    key: 'tab',
    label: 'Next tab',
    run: () => {
      const { tabs: names, shown, show } = tabs;
      const next = names[(names.indexOf(shown) + 1) % names.length];

      if (next) show(next);
    },
  };

  useEffect(() => claimTab(), []);

  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} maxWidth={TEXT_WIDTH}>
      <box flexDirection="column" flexShrink={0} paddingX={1}>
        <Line fg={hex.text} attributes={TextAttributes.BOLD}>
          {title}
          <span fg={hex.muted}>{note ? `  ${note}` : ''}</span>
        </Line>
        <Facts facts={facts} />
        {links.length > 0 && (
          <box flexDirection="row" gap={3}>
            {links.map((link) => (
              <LinkText key={link.label} {...link} />
            ))}
          </box>
        )}
        {several && <TabBar {...tabs} />}
      </box>
      <box flexDirection="column" flexGrow={1} flexShrink={1} marginTop={1}>
        <RowList
          key={`${id} ${tabs.shown}`}
          name={`${id} ${tabs.shown}`}
          rows={rows}
          extra={several ? [nextTab] : []}
          acts={acts}
        />
      </box>
    </box>
  );
};
