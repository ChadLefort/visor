import { FRAME_PHOTO_ORDERS } from '@visor/shared/frame';
import { Bone, Lines, lineWidth, range, skeleton } from '@visor/ui/Skeleton';
import { Image, LayoutGrid, Moon, Smartphone, Sun } from 'lucide-react';
import type { FC } from 'react';

import { useRememberedCount } from '@/web/settings/remembered-counts';
import { TextBones } from '@/web/settings/SettingsBones';

import { FRAME_APP_INTRO, heldText } from './frame-app-text';
import { FrameStage } from './FrameStage';
import { SCALES } from './layout-editor';
import { Browser } from './WhereItShows';

// A choice of a few, its options as they'll be with none picked yet.
const SegmentedBones: FC<{ options: readonly { label: string }[] }> = ({ options }) => (
  <div className="frame-segmented-inline">
    <div className="segmented">
      {options.map(({ label }) => (
        <span key={label} className="segment">
          {label}
        </span>
      ))}
    </div>
  </div>
);

// A control's place: its box at the app's height, as wide as `width`.
const ControlBone: FC<{ width: number }> = ({ width }) => (
  <Bone width={width} height="var(--control-height)" className="bone-box" />
);

// What the wall shows now, the frame at its size, and where it shows with its brightness.
const NowBones: FC = () => {
  const frames = useRememberedCount('frame:devices', 0);

  return (
    <section className="sp-now-row" aria-label="The frame now">
      <figure className="sp-wall">
        <div className="sp-wall-stage">
          <FrameStage />
        </div>
        <figcaption className="sp-caption">
          <span className="sp-dot" />
          <span>
            <TextBones text="No frame is online. Idle, it shows photos; a tap shows Today." />
          </span>
        </figcaption>
      </figure>
      <div className="sp-side">
        <div className="sp-where-list">
          <h2 className="sp-h2 sp-h2-small">Where it shows</h2>
          <ul>
            {range(frames).map((index) => (
              <li key={index} className="sp-where">
                <span className="sp-where-icon" />
                <div className="sp-where-text settings-lines">
                  <Bone width={lineWidth(index)} />
                  <Lines count={2} offset={index} />
                </div>
              </li>
            ))}
            <Browser />
          </ul>
        </div>
        <section className="sp-bright">
          <div className="sp-bright-head">
            <h2 className="sp-h2 sp-h2-small">
              <Sun size={18} aria-hidden="true" />
              Brightness
            </h2>
            <span className="switch">
              <Bone width={36} height={20} />
              <span className="sp-label">The frame&apos;s own by day</span>
            </span>
          </div>
          {['By day', 'At night'].map((label) => (
            <div key={label} className="sp-level">
              <span className="sp-label">{label}</span>
              <span className="settings-slider-track" />
              <output>
                <Bone width="4ch" />
              </output>
            </div>
          ))}
        </section>
      </div>
    </section>
  );
};

// Photos: where they come from, their order and time, and how they fit.
const PhotosBones: FC = () => (
  <section className="sp-card">
    <h2 className="sp-h2">
      <Image size={20} aria-hidden="true" />
      Photos
      <span className="sp-aside">
        <Bone width="10ch" />
      </span>
    </h2>
    <p className="sp-text">
      <TextBones text="Connect Immich under Bot, Connectors to show your photos while the frame is idle." />
    </p>
    <div className="sp-row sp-wrap">
      <div className="sp-stack">
        <span className="sp-label">Order</span>
        <SegmentedBones options={FRAME_PHOTO_ORDERS} />
      </div>
      <div className="sp-stack">
        <span className="sp-label">Each photo</span>
        <ControlBone width={156} />
      </div>
    </div>
    <div className="sp-stack">
      <span className="sp-label">Fit</span>
      <div className="sp-fits">
        {[
          ['fit', 'Whole photo', "Shows all of it, on the theme's background."],
          ['fill', 'Fill the screen', 'Crops around faces Immich found, or keeps the top.'],
        ].map(([fit, name, about]) => (
          <span key={fit} className="sp-fit">
            <span className="sp-fit-art" data-fit={fit} aria-hidden="true" />
            <span className="sp-fit-name">{name}</span>
            <span className="sp-label">{about}</span>
          </span>
        ))}
      </div>
    </div>
  </section>
);

// Screens: a thumbnail for each, Edit screens, the size and when it goes back to photos.
const ScreensBones: FC = () => {
  const tabs = useRememberedCount('frame:tabs', 3);

  return (
    <section className="sp-card">
      <h2 className="sp-h2">
        <LayoutGrid size={20} aria-hidden="true" />
        Screens
      </h2>
      <div className="sp-screens">
        {range(tabs + 3).map((index) => (
          <span key={index} className="sp-screen">
            <span className="sb-thumb" />
            <Bone width={lineWidth(index + 4)} />
          </span>
        ))}
      </div>
      <p className="sp-text">
        <TextBones text="Tap the photos for Today and swipe between tabs. After 1 min without a touch, the frame goes back to photos." />
      </p>
      <div className="sp-screens-foot">
        <ControlBone width={135} />
        <div className="sp-row sp-wrap sp-screens-controls">
          <span className="sp-row sp-size">
            <span className="sp-label">Size</span>
            <SegmentedBones options={SCALES} />
          </span>
          <span className="sp-row sp-size">
            <span className="sp-label">Back to photos after</span>
            <ControlBone width={120} />
          </span>
        </div>
      </div>
    </section>
  );
};

// Night: its hours, the day as a band with the hours under it, and what it shows.
const NightBones: FC = () => (
  <section className="sp-card sp-night">
    <h2 className="sp-h2">
      <Moon size={20} aria-hidden="true" />
      Night
      <span className="sp-aside sp-times">
        {['From', 'until'].map((word) => (
          <span key={word} className="sp-time-pick">
            {word}
            <span className="sp-field date-input">
              <Bone width="7ch" />
            </span>
          </span>
        ))}
      </span>
    </h2>
    <div className="sp-band-box">
      <div className="sp-band" />
    </div>
    <p className="sp-text">
      <TextBones text="From 10 PM until 7 AM the frame shows only a dim clock. Drag an end of the band or type the times." />
    </p>
  </section>
);

// The frame app: what Visor holds, its button, and a row for each paired frame with its own button.
const AppBones: FC = () => {
  const frames = useRememberedCount('frame:devices', 0);

  return (
    <section className="sp-card sp-app">
      <h2 className="sp-h2">
        <Smartphone size={20} aria-hidden="true" />
        Frame app
      </h2>
      <p className="sp-text">
        <TextBones text={FRAME_APP_INTRO} />
      </p>
      <div className="sp-row sp-wrap">
        <ControlBone width={150} />
        <span className="sp-mono">
          <TextBones text={heldText(undefined)} />
        </span>
      </div>
      {frames > 0 && (
        <ul className="sp-app-frames">
          {range(frames).map((index) => (
            <li key={index} className="sp-where">
              <div className="sp-where-text">
                <div className="sp-where-name">
                  <span>
                    <TextBones text="Wall frame" />
                  </span>
                </div>
                <div className="sp-where-meta">
                  <span>
                    <TextBones text="Runs 2.0.2 · build 20002 · signed 430F70E2…050B" />
                  </span>
                </div>
                <div className="sp-where-meta">
                  <span>
                    <TextBones text="Ready to update to 2.1.0." />
                  </span>
                </div>
              </div>
              <ControlBone width={150} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

/**
 * Settings, Frame while its settings load: the frame now and where it shows, then Photos, Screens,
 * Night and the frame app, each card in its place with its controls as bones.
 */
export const FrameBones: FC = () => (
  <div className="settings-bones" {...skeleton('Loading frame settings')}>
    <NowBones />
    <div className="sp-cards">
      <PhotosBones />
      <ScreensBones />
      <NightBones />
      <AppBones />
    </div>
  </div>
);
