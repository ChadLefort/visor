import { Bone, skeleton } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { FieldBone } from '@/web/settings/SettingsBones';

/**
 * Linking while it loads, in the shape of an instance on its own, the usual case: its address,
 * an invite code to join with, and a way to start a group.
 */
export const LinkBones: FC = () => (
  <div className="settings-bones" {...skeleton('Loading linked instances')}>
    <FieldBone label={150} className="field-mono" description />
    <div className="settings-link-join">
      <FieldBone label={80} className="field-mono" />
      <Bone width={64} height="var(--control-height)" className="bone-box" />
    </div>
    <div className="settings-actions">
      <Bone width={170} height="var(--control-height)" className="bone-box" />
    </div>
  </div>
);
