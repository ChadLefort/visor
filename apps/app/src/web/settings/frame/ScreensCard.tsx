import { Link } from '@tanstack/react-router';
import type { FrameLayout, FrameSettingsView } from '@visor/shared/frame';
import { Button } from '@visor/ui/controls';
import { LayoutGrid, Plus } from 'lucide-react';
import { type FC, type ReactNode, useId } from 'react';

import type { useFrameChange } from './frame-save';
import { IdleSelect } from './IdleSelect';
import { addTab, IDLE_SCREEN, idleLabel, idleSentence, NIGHT_SCREEN } from './layout-editor';
import { ScreenThumb } from './ScreenThumb';
import { Segmented } from './Segmented';
import type { FrameLive } from './use-frame-stream';
import { firstPhoto } from './use-frame-stream';

const SCALES = [
  { id: 'compact', label: 'Compact' },
  { id: 'standard', label: 'Standard' },
  { id: 'large', label: 'Large' },
] as const;

type CardProps = {
  view: FrameSettingsView;
  live: FrameLive;
  change: ReturnType<typeof useFrameChange>;
};

// A screen's thumbnail, opening Edit screens on it.
const Screen: FC<{ screen: string; name: string; children: ReactNode }> = ({
  screen,
  name,
  children,
}) => (
  <Link to="/settings/frame/screens" search={{ screen }} className="sp-screen">
    {children}
    <span>{name}</span>
  </Link>
);

// Edit screens, then the size of everything and the idle timeout, at the card's foot.
const ScreensFoot: FC<{ layout: FrameLayout; change: CardProps['change'] }> = ({
  layout,
  change,
}) => (
  <div className="sp-screens-foot">
    <Link to="/settings/frame/screens" className="button button-primary sp-edit-screens">
      <LayoutGrid size={16} aria-hidden="true" />
      Edit screens
    </Link>
    <div className="sp-row sp-wrap sp-screens-controls">
      {/* Each label and its choices stay on one row, together. */}
      <span className="sp-row sp-size">
        <span className="sp-label">Size</span>
        <Segmented
          inline
          label="Size"
          options={SCALES}
          value={layout.scale}
          onChange={(scale) =>
            change(
              { layout: { ...layout, scale } },
              `Everything on the frame is ${scale === 'standard' ? 'standard size' : scale}.`,
            )
          }
          disabled={false}
        />
      </span>
      <span className="sp-row sp-size">
        <span className="sp-label">Back to photos after</span>
        <IdleSelect
          value={layout.idleAfter}
          onChange={(idleAfter) =>
            change(
              { layout: { ...layout, idleAfter } },
              idleAfter
                ? `The frame goes back to photos after ${idleLabel(idleAfter)}.`
                : 'The frame stays on the dashboard.',
            )
          }
        />
      </span>
    </div>
  </div>
);

/** Screens: every screen in miniature, Edit screens, and the size of everything on the frame. */
export const ScreensCard: FC<CardProps> = ({ view, live, change }) => {
  const title = useId();
  const { layout } = view;
  const photo = firstPhoto(live);

  return (
    <section className="sp-card" aria-labelledby={title} data-setting-id="frame.screens">
      <h2 id={title} className="sp-h2">
        <LayoutGrid size={20} aria-hidden="true" />
        Screens
      </h2>
      <div className="sp-screens">
        <Screen screen={IDLE_SCREEN} name="Photos, idle">
          <ScreenThumb
            cards={layout.idle}
            header={false}
            kind="photos"
            {...(photo ? { photo } : {})}
          />
        </Screen>
        {layout.tabs.map((tab, index) => (
          <Screen key={tab.id} screen={tab.id} name={`${index + 1} · ${tab.title}`}>
            <ScreenThumb cards={tab.pages[0]?.cards ?? []} header kind="tab" center={tab.center} />
          </Screen>
        ))}
        <Screen screen={NIGHT_SCREEN} name="Night">
          <ScreenThumb cards={[]} header={false} kind="night" />
        </Screen>
        <Button
          className="sp-screen"
          isDisabled={layout.tabs.length >= 6}
          onPress={() => change({ layout: addTab(layout) }, 'Added a tab.')}
        >
          <span className="sb-thumb sp-add-thumb">
            <Plus size={22} aria-hidden="true" />
          </span>
          <span>Add a tab</span>
        </Button>
      </div>
      <p className="sp-text">
        Tap the photos for {layout.tabs[0]?.title ?? 'the first tab'} and swipe between tabs.{' '}
        {idleSentence(layout.idleAfter)}
      </p>
      <ScreensFoot layout={layout} change={change} />
    </section>
  );
};
