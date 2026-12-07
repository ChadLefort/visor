import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import type { FC, ReactNode } from 'react';

import { FrameStage } from './FrameStage';
import { CARD_LIBRARY } from './layout-editor';
import { useRememberedTabs } from './remembered-tabs';

const ShotBone: FC<{ index: number }> = ({ index }) => (
  <span className="se-shot" style={wave(index)}>
    <span className="sb-thumb" />
    <span className="se-name">
      <Bone width={lineWidth(index + 4)} />
    </span>
  </span>
);

const StripBones: FC = () => {
  const tabs = useRememberedTabs();

  return (
    <section className="se-strip" {...skeleton("Loading the frame's screens")}>
      <ShotBone index={0} />
      <span className="se-pill">Tap</span>
      <div className="se-group">
        <span className="se-tabs">
          {range(tabs).map((index) => (
            <span key={index}>
              <ShotBone index={index + 1} />
              {/* oxlint-disable-next-line visor/comments */}
              {/* The editor opens on the first tab, whose add-page button makes every tab that much taller. */}
              {index === 0 && (
                <span className="se-pages">
                  <Bone width={22} height={22} className="bone-box" />
                </span>
              )}
            </span>
          ))}
        </span>
        <ShotBone index={tabs + 1} />
      </div>
      <span className="se-pill">
        <Bone width={180} />
      </span>
      <span className="sb-spacer" />
      <span className="se-pill">
        <Bone width={80} />
      </span>
      <ShotBone index={tabs + 2} />
    </section>
  );
};

const AddBones: FC = () => (
  <aside className="se-panel se-add-panel" aria-hidden="true">
    <div className="frame-segmented-inline">
      <div className="segmented">
        <span className="segment">
          <Bone width={37} />
        </span>
        <span className="segment">
          <Bone width={49} />
        </span>
      </div>
    </div>
    <div className="se-kinds">
      {range(CARD_LIBRARY.length).map((index) => (
        <span key={index} className="se-kind" style={wave(index)}>
          <span className="se-kind-icon" />
          <span className="se-skeleton-text">
            <Bone width={lineWidth(index)} />
            <small>
              <Bone width={lineWidth(index + 3)} />
            </small>
          </span>
        </span>
      ))}
    </div>
    <p className="se-note se-foot se-hint-keys">
      <span className="se-skeleton-text">
        <Bone width="90%" />
        <Bone width="40%" />
      </span>
    </p>
    <p className="se-note se-foot se-hint-touch">
      <Bone width="80%" />
    </p>
  </aside>
);

// A field: its label over a control as tall as the app's, and any hint under it. A combo box's
// keeps the room of its button, which a touch screen makes 44 px tall inside the box's border.
const FieldBone: FC<{ label: number; button?: boolean; children?: ReactNode }> = ({
  label,
  button = false,
  children,
}) => (
  <div className="field">
    <span className="field-label">
      <Bone width={label} />
    </span>
    <span className="combo-group bone-field">
      <Bone width={0} height="calc(var(--control-height) - 2px)" />
      {button && <span className="icon-button" />}
    </span>
    {children}
  </div>
);

const PickedBones: FC = () => (
  <aside className="se-panel se-picked" aria-hidden="true">
    <h2>
      <Bone width="40%" />
    </h2>
    <FieldBone label={40} />
    <FieldBone label={32} button>
      <span className="se-note field-description">
        <Bone width="85%" />
      </span>
    </FieldBone>
    <span className="settings-checkbox se-check">
      <Bone width={20} height={20} className="bone-icon" />
      <Bone width={120} />
    </span>
    <span className="se-note">
      <Bone width="90%" />
    </span>
    <div className="se-stack">
      <span className="se-label">
        <Bone width={40} />
      </span>
      <span className="se-page-row">
        <Bone width={48} height={38} className="bone-box" />
      </span>
      <Bone width={128} height="var(--control-height)" className="bone-box" />
    </div>
    <p className="se-note se-skeleton-text">
      <Bone width="92%" />
      <Bone width="60%" />
    </p>
    <span className="sb-spacer" />
    <Bone width={143} height="var(--control-height)" className="bone-box se-remove" />
  </aside>
);

export const ScreensSkeleton: FC<{ bar: ReactNode }> = ({ bar }) => (
  <div className="se-page">
    {bar}
    <StripBones />
    <div className="se-body" aria-hidden="true" data-skeleton="">
      <AddBones />
      <section className="se-center">
        <FrameStage />
        <p className="se-note se-hint-keys">
          Drag a card to move it, or its corner to resize it. Arrow keys move the picked card, Shift
          and arrows resize it.
        </p>
        <p className="se-note se-hint-touch">Drag a card to move it, or its corner to resize it.</p>
      </section>
      <PickedBones />
    </div>
  </div>
);
