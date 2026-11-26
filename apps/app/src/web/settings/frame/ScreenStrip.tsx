import {
  FRAME_IDLE_AFTER_DEFAULT,
  FRAME_PAGES_MAX,
  type FrameLayout,
  type FrameNight,
  type FrameScreen,
} from '@visor/shared/frame';
import { Button } from '@visor/ui/controls';
import { GripVertical, Image, Moon, Plus } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import {
  Button as AriaButton,
  GridList,
  GridListItem,
  ToggleButton,
  ToggleButtonGroup,
  useDragAndDrop,
} from 'react-aria-components';

import { FrameIcon } from './FrameIcon';
import { IdleSelect } from './IdleSelect';
import {
  addPage,
  clockLabel,
  IDLE_SCREEN,
  idleLabel,
  moveTabs,
  NIGHT_SCREEN,
} from './layout-editor';
import { ScreenThumb } from './ScreenThumb';

type StripProps = {
  layout: FrameLayout;
  night: FrameNight;
  photo?: string;
  screen: string;
  /** The page of the picked tab shown below. */
  page: number;
  onScreen: (screen: string, page?: number) => void;
  onLayout: (layout: FrameLayout, text: string) => void;
  onAdd: () => void;
};

const Shot: FC<{ thumb: ReactNode; name: ReactNode; on: boolean }> = ({ thumb, name, on }) => (
  <span className="se-shot" data-on={on ? '' : undefined}>
    {thumb}
    <span className="se-name">{name}</span>
  </span>
);

// A screen that isn't a tab: Photos or Night, picked like a tab.
const Other: FC<{ on: boolean; onPress: () => void; label: string; children: ReactNode }> = ({
  on,
  onPress,
  label,
  children,
}) => (
  <ToggleButton className="se-other" aria-label={label} isSelected={on} onChange={() => onPress()}>
    {children}
  </ToggleButton>
);

type PagesProps = {
  tab: FrameScreen;
  on: boolean;
  page: number;
  onPage: (page: number) => void;
  onAdd: () => void;
};

// A tab's pages as small numbered thumbnails under it, once it has more than one, and on the
// picked tab a way to add one, up to five.
const Pages: FC<PagesProps> = ({ tab, on, page, onPage, onAdd }) => (
  <span className="se-pages">
    {tab.pages.length > 1 && (
      <ToggleButtonGroup
        aria-label={`${tab.title} pages`}
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={on ? [String(page)] : []}
        onSelectionChange={(keys) => {
          const [key] = keys;

          if (key !== undefined) onPage(Number(key));
        }}
        style={{ display: 'contents' }}
      >
        {tab.pages.map((item, at) => (
          <ToggleButton
            // Pages have no ids; their place is what they are.
            // oxlint-disable-next-line react/no-array-index-key
            key={at}
            id={String(at)}
            className="se-page-shot"
            aria-label={`${tab.title}, page ${at + 1}`}
          >
            <ScreenThumb cards={item.cards} header={false} kind="tab" center={tab.center} />
            <span>{at + 1}</span>
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    )}
    {on && tab.pages.length < FRAME_PAGES_MAX && (
      <AriaButton className="se-page-add" aria-label={`Add a page to ${tab.title}`} onPress={onAdd}>
        <Plus size={12} aria-hidden="true" />
      </AriaButton>
    )}
  </span>
);

const TabShot: FC<{ tab: FrameScreen; on: boolean }> = ({ tab, on }) => (
  <Shot
    on={on}
    thumb={<ScreenThumb cards={tab.pages[0]?.cards ?? []} header kind="tab" center={tab.center} />}
    name={
      <>
        {tab.icon && <FrameIcon name={tab.icon} size={13} />}
        {tab.title}
      </>
    }
  />
);

// The tabs, dragged into order inside their group, or moved with the keyboard's drag and drop.
const Tabs: FC<StripProps> = ({ layout, screen, page, onScreen, onLayout }) => {
  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) => [...keys].map((key) => ({ 'text/plain': String(key) })),
    getAllowedDropOperations: () => ['move'],
    onReorder: ({ keys, target }) => {
      const moved = new Set([...keys].map(String));

      const next = moveTabs(
        layout,
        moved,
        String(target.key),
        target.dropPosition === 'after' ? 'after' : 'before',
      );

      const at = next.tabs.findIndex((tab) => moved.has(tab.id));
      const [first] = next.tabs.filter((tab) => moved.has(tab.id));

      onLayout(next, `Moved ${first?.title ?? 'the tab'} to tab ${at + 1}.`);
    },
  });

  return (
    <GridList
      className="se-tabs"
      aria-label="Tabs, left to right"
      layout="grid"
      items={layout.tabs}
      selectionMode="single"
      selectionBehavior="replace"
      disallowEmptySelection
      selectedKeys={layout.tabs.some((tab) => tab.id === screen) ? [screen] : []}
      onSelectionChange={(keys) => {
        const [key] = keys === 'all' ? [] : [...keys];

        if (key !== undefined) onScreen(String(key));
      }}
      dragAndDropHooks={dragAndDropHooks}
      // Items drawn from the picked screen and page are drawn again when those change.
      dependencies={[screen, page]}
    >
      {(tab) => (
        <GridListItem id={tab.id} textValue={tab.title} className="se-tab">
          <TabShot tab={tab} on={tab.id === screen} />
          <Pages
            tab={tab}
            on={tab.id === screen}
            page={page}
            onPage={(at) => onScreen(tab.id, at)}
            onAdd={() => {
              onLayout(
                addPage(layout, tab.id),
                `Added page ${tab.pages.length + 1} to ${tab.title}.`,
              );
              onScreen(tab.id, tab.pages.length);
            }}
          />
          <AriaButton slot="drag" className="se-drag" aria-label={`Move ${tab.title}`}>
            <GripVertical size={14} aria-hidden="true" />
          </AriaButton>
        </GridListItem>
      )}
    </GridList>
  );
};

/**
 * Every screen in the order the frame moves through them: the photos, a tap to the tabs in their
 * dashed group, back to the photos after a minute, and night at its hours. Picking one shows it
 * below.
 */
export const ScreenStrip: FC<StripProps> = (props) => {
  const { layout, night, photo, screen, onScreen, onAdd } = props;

  return (
    <section className="se-strip" aria-label="Screens, in order">
      <Other on={screen === IDLE_SCREEN} label="Photos" onPress={() => onScreen(IDLE_SCREEN)}>
        <Shot
          on={screen === IDLE_SCREEN}
          thumb={
            <ScreenThumb
              cards={layout.idle}
              header={false}
              kind="photos"
              {...(photo ? { photo } : {})}
            />
          }
          name={
            <>
              <Image size={13} aria-hidden="true" />
              Photos
            </>
          }
        />
      </Other>
      <span className="se-pill">Tap</span>
      <div className="se-group">
        <Tabs {...props} />
        <Button className="se-other se-add" isDisabled={layout.tabs.length >= 6} onPress={onAdd}>
          <Shot
            on={false}
            thumb={
              <span className="sb-thumb se-add-thumb">
                <Plus size={18} aria-hidden="true" />
              </span>
            }
            name="Add a tab"
          />
        </Button>
      </div>
      <IdleSelect
        className="se-pill se-pill-back"
        value={layout.idleAfter}
        onChange={(idleAfter) =>
          props.onLayout(
            { ...layout, idleAfter },
            idleAfter
              ? `The frame goes back to photos after ${idleLabel(idleAfter)}.`
              : 'The frame stays on the dashboard.',
          )
        }
      >
        {layout.idleAfter === 0
          ? 'Stays on the dashboard'
          : `${idleLabel(layout.idleAfter ?? FRAME_IDLE_AFTER_DEFAULT)} without a touch: back to photos`}
      </IdleSelect>
      <span className="sb-spacer" />
      <span className="se-pill">
        {night.start === night.end
          ? 'No night'
          : `${clockLabel(night.start)} to ${clockLabel(night.end)}`}
      </span>
      <Other on={screen === NIGHT_SCREEN} label="Night" onPress={() => onScreen(NIGHT_SCREEN)}>
        <Shot
          on={screen === NIGHT_SCREEN}
          thumb={<ScreenThumb cards={[]} header={false} kind="night" />}
          name={
            <>
              <Moon size={13} aria-hidden="true" />
              Night
            </>
          }
        />
      </Other>
    </section>
  );
};
