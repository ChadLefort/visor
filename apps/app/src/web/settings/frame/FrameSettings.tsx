import { FRAME_PAGE_PATH, type FrameSettingsView } from '@visor/shared/frame';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { ExternalLink } from 'lucide-react';
import type { FC } from 'react';
import { Link } from 'react-aria-components';

import { useRememberCounts } from '@/web/settings/remembered-counts';

import { BrightnessCard } from './BrightnessCard';
import { FRAME_CHANGES, useFrameChange, useShownFrame } from './frame-save';
import { FrameAppCard } from './FrameAppCard';
import { FrameBones } from './FrameSkeleton';
import { NightCard } from './NightCard';
import { PhotosCard } from './PhotosCard';
import { SaveState } from './SaveState';
import { ScreensCard } from './ScreensCard';
import { useFrameStream } from './use-frame-stream';
import { WallNow } from './WallNow';
import { PairFrame, WhereItShows } from './WhereItShows';
import './frame-settings.css';

const Cards: FC<{ view: FrameSettingsView }> = ({ view }) => {
  const live = useFrameStream();
  const change = useFrameChange();

  useRememberCounts({
    'frame:devices': view.devices.length,
    'frame:tabs': view.layout.tabs.length,
  });

  return (
    <>
      <section className="sp-now-row" aria-label="The frame now">
        <WallNow view={view} live={live} />
        <div className="sp-side">
          <WhereItShows view={view} />
          <BrightnessCard view={view} change={change} />
        </div>
      </section>
      <div className="sp-cards">
        <PhotosCard view={view} live={live} change={change} />
        <ScreensCard view={view} live={live} change={change} />
        <NightCard view={view} change={change} />
        <FrameAppCard view={view} />
      </div>
    </>
  );
};

/**
 * Settings, Frame: what the wall shows now, where the frame shows and its brightness, then Photos,
 * Screens, Night and the frame's app. Every choice saves as it's made, with Undo, and the frame follows at once.
 */
export const FrameSettings: FC = () => {
  const { settings, view } = useShownFrame();

  return (
    <div className="frame-settings">
      <header className="sp-header">
        <div className="sp-title">
          <p className="sp-text">
            Your photos, your day and your home on the wall, and in any browser where you're signed
            in.
          </p>
        </div>
        <SaveState saved="Saved. The frame changed just now." changes={FRAME_CHANGES} />
        <Link className="button button-quiet" href={FRAME_PAGE_PATH} data-setting-id="frame.open">
          <ExternalLink size={16} aria-hidden="true" />
          Open the dashboard
        </Link>
        <PairFrame lan={settings.data?.lan ?? false} />
      </header>
      {settings.isPending && <FrameBones />}
      {settings.error && (
        <ErrorNotice retry={() => void settings.refetch()}>{errorText(settings.error)}</ErrorNotice>
      )}
      {view && <Cards view={view} />}
    </div>
  );
};
