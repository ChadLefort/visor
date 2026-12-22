import { useTerminalDimensions } from '@opentui/react';
import { PaneProvider, usePane } from '@visor/cli-shared/app/pane';
import { Hints } from '@visor/cli-shared/components/Hints';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { endKey } from '@visor/cli-shared/navigation/end-key';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { isBackKey } from '@visor/cli-shared/navigation/keyboard';
import { hintsOf, pressMove } from '@visor/cli-shared/navigation/moves';
import { useOpenKeys } from '@visor/cli-shared/shortcuts/open-keys';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

import { keepListHidden } from './kept-list';
import { PagePaneProvider } from './page-pane';
import type { PagePane } from './page-pane';
import { focusedKeys, pageMoves, useKeysOf, usePage, usePageStore } from './store';

const LIST_WIDTH = 40;
const RULE = 3;
const BESIDE_FROM = 100;
const TEXT_WIDTH = 100;

const FORWARD = new Set(['l', 'right']);

const usePageLayout = (hasList: boolean) => {
  const window = useTerminalDimensions();
  const pane = usePage((state) => state.pane);
  const hidden = usePage((state) => state.listHidden);
  const beside = window.width >= BESIDE_FROM;
  const list = hasList && (beside ? !hidden : pane === 'list');
  const focused: PagePane = list && pane === 'list' ? 'list' : 'item';

  return { beside, list, item: beside || !list, focused };
};

type PageLayout = ReturnType<typeof usePageLayout>;

type PageKeysOptions = { layout: PageLayout; hasList: boolean; onBack: () => void };

const usePageKeys = ({ layout, hasList, onBack }: PageKeysOptions) => {
  const store = usePageStore();
  const { focus, toggleList } = store.getState();
  const { beside, list, focused } = layout;
  const canReturn = hasList && focused === 'item' && (list || !beside);
  const run = useRun();

  const toggle = () => {
    toggleList();
    run(async () => keepListHidden(store.getState().listHidden));
  };

  useKeysOf('page', {
    here: hasList && beside ? [{ key: 'ctrl+e', label: 'List', run: toggle }] : [],
    acts: [],
    press: () => false,
  });

  const take = (key: string) => {
    const state = store.getState();

    if (pressMove(pageMoves(state), key) || focusedKeys(state)?.press(key)) return true;

    if (isBackKey(key) && canReturn) focus('list');
    else if (isBackKey(key)) onBack();
    else if (FORWARD.has(key) && focused === 'list') focus('item');
    else return false;

    return true;
  };

  useViewKeyboard((event) => {
    if (event.eventType === 'release') return;

    endKey(event, () => take(keyName(event)));
  });
};

const PageHints = () => {
  const { width } = usePane();
  const openKeys = useOpenKeys();
  const moves = pageMoves(usePage((state) => state));

  return (
    <Hints
      hints={hintsOf(moves)}
      always={{ key: 'space', label: 'Keys', run: openKeys }}
      width={width}
    />
  );
};

type PageProps = { onBack: () => void; list?: ReactNode; children?: ReactNode };

export const Page = ({ onBack, list, children }: PageProps) => {
  const hex = useHex();
  const { width, height } = usePane();
  const hasList = list !== undefined;
  const layout = usePageLayout(hasList);
  const listWidth = layout.beside ? LIST_WIDTH : width;
  const itemWidth = Math.min(TEXT_WIDTH, layout.list ? width - LIST_WIDTH - RULE : width);
  const { beside, focused } = layout;

  usePageKeys({ layout, hasList, onBack });

  return (
    <box flexDirection="column" flexGrow={1} gap={1}>
      <box flexDirection="row" flexGrow={1} flexShrink={1}>
        {layout.list && (
          <box flexDirection="column" width={listWidth} flexShrink={0}>
            <PagePaneProvider value={{ pane: 'list', focused: focused === 'list', beside }}>
              <PaneProvider value={{ width: listWidth, height }}>{list}</PaneProvider>
            </PagePaneProvider>
          </box>
        )}
        {layout.item && (
          <box
            flexDirection="column"
            flexGrow={1}
            flexShrink={1}
            {...(layout.list && { border: ['left'], borderColor: hex.border, paddingLeft: 1 })}
          >
            <PagePaneProvider value={{ pane: 'item', focused: focused === 'item', beside }}>
              <PaneProvider value={{ width: itemWidth, height }}>
                <box flexDirection="column" flexGrow={1} flexShrink={1} maxWidth={TEXT_WIDTH}>
                  {children}
                </box>
              </PaneProvider>
            </PagePaneProvider>
          </box>
        )}
      </box>
      <PageHints />
    </box>
  );
};
