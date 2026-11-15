import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC, ReactNode } from 'react';

import { FrameStage } from './FrameStage';

// A screen in the strip: its thumbnail and its name under it.
const ShotBone: FC<{ index: number }> = ({ index }) => (
  <span className="se-shot" style={wave(index)}>
    <span className="sb-thumb" />
    <span className="se-name">
      <Bone width={lineWidth(index + 4)} />
    </span>
  </span>
);

// The strip as the usual frame has it: Photos, three tabs and Add a tab, when it goes back to
// photos, and Night at its hours.
const StripBones: FC = () => (
  <section className="se-strip" {...skeleton("Loading the frame's screens")}>
    <ShotBone index={0} />
    <span className="se-pill">Tap</span>
    <div className="se-group">
      <span className="se-tabs">
        {range(3).map((index) => (
          <ShotBone key={index} index={index + 1} />
        ))}
      </span>
      <ShotBone index={4} />
    </div>
    <span className="se-pill">
      <Bone width={180} />
    </span>
    <span className="sb-spacer" />
    <span className="se-pill">
      <Bone width={80} />
    </span>
    <ShotBone index={5} />
  </section>
);

// What can be added: the Cards and Devices switch, then a row for each kind of card.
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
      {range(8).map((index) => (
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

// The picked tab's panel: its name, the Name and Icon fields, Center the cards, its pages and
// Remove this tab.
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

/**
 * Edit screens while the frame's settings load: the bar as it will be, the strip of screens, the
 * cards to add, the frame at its size and the picked tab's panel, in their places.
 */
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
