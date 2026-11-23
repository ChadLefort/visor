import { Bone, lineWidth, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { BrowserBones } from './BrowserBones';
import { SectionFrame } from './SectionFrame';
import type { Section } from './sections';
import { FieldBone } from './SettingsBones';

// A section without bones of its own takes two plain ones.
const PlainBones: FC = () =>
  [0, 1].map((index) => (
    <fieldset key={index} className="settings-section" style={wave(index * 4)}>
      <legend>
        <Bone width={lineWidth(index)} className="settings-inline-bone" />
      </legend>
      <p className="settings-section-description">
        <Bone width={lineWidth(index + 2)} className="settings-inline-bone" />
      </p>
      <FieldBone label={110} />
      <FieldBone label={70} />
    </fieldset>
  ));

// Sections whose words don't wait on Settings, drawn as they'll be.
const BONES: Partial<Record<Section['id'], FC>> = { browser: BrowserBones };

const SkeletonBody: FC<{ section?: Section }> = ({ section }) => {
  const Bones = (section && BONES[section.id]) ?? PlainBones;

  return (
    <div className="settings-form" {...skeleton('Loading settings')}>
      <Bones />
    </div>
  );
};

/** Settings while they load, in the open section's own frame, so its title is in place already. */
export const SettingsSkeleton: FC<{ section?: Section }> = ({ section }) =>
  section ? (
    <SectionFrame section={section}>
      <SkeletonBody section={section} />
    </SectionFrame>
  ) : (
    <SkeletonBody />
  );
