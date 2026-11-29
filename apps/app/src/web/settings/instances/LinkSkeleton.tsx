import { Bone, range, skeleton } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { useRememberedCount } from '~/web/settings/remembered-counts';
import { FieldBone, TextBones } from '~/web/settings/SettingsBones';

import { INSTANCE_COUNT_KEYS } from './count-keys';
import { SYNC_NOTE, SYNC_SWITCHES } from './link-sync';

type MemberBonesProps = {
  count: number;
  label: string;
  /** The usual line under a member's name, so its bones wrap onto the lines it will. */
  detail?: string;
};

export const MemberBones: FC<MemberBonesProps> = ({ count, label, detail }) => (
  <ul className="settings-members" {...skeleton(label)}>
    {range(count).map((index) => (
      <li key={index} className="settings-member">
        <Bone width={20} height={20} className="bone-icon" />
        <span className="settings-member-name">
          <strong>
            <Bone width="30%" className="settings-inline-bone" />
          </strong>
          <span>
            {detail ? (
              <TextBones text={detail} />
            ) : (
              <Bone width="45%" className="settings-inline-bone" />
            )}
          </span>
        </span>
        <div className="settings-member-actions">
          <Bone width={60} height="var(--control-height)" className="bone-box" />
        </div>
      </li>
    ))}
  </ul>
);

const LinkedBones: FC<{ members: number }> = ({ members }) => (
  <>
    <MemberBones count={members} label="Loading linked instances" />
    <div className="settings-actions">
      <Bone width={170} height="var(--control-height)" className="bone-box" />
      <Bone width={150} height="var(--control-height)" className="bone-box" />
    </div>
    {SYNC_SWITCHES.map((item) => (
      <span key={item.key} className="switch">
        <span className="settings-switch-label">
          <strong>{item.label}</strong>
          <span>{item.description}</span>
        </span>
        <Bone width={36} height={20} />
      </span>
    ))}
    <p className="settings-section-description">{SYNC_NOTE}</p>
  </>
);

export const LinkBones: FC = () => {
  const members = useRememberedCount(INSTANCE_COUNT_KEYS.linkMembers, 0);

  if (members) return <LinkedBones members={members} />;

  return (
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
};

export const SharedBones: FC<{ phones: boolean }> = ({ phones }) => (
  <div className="settings-bones" {...skeleton('Loading sharing')}>
    <div className="field">
      <span className="field-label">Network name</span>
      <div className="settings-share-name">
        <div className="settings-share-affix">
          <Bone width="100%" height="var(--control-height)" />
        </div>
      </div>
    </div>
    <p className="settings-share-status">
      <TextBones text="Others reach this Mac at https://visor-name.local:3141" />
      <Bone width={36} height={36} className="bone-box" />
    </p>
    {phones && (
      <div className="settings-share-row settings-share-divided">
        <span className="settings-switch-label">
          <strong>Phones and browsers</strong>
          <span>
            <TextBones text="No trusted devices yet" />
          </span>
        </span>
        <Bone width={130} height="var(--control-height)" className="bone-box" />
      </div>
    )}
    <div className="settings-share-disclosure settings-share-divided">
      <Bone width={220} height="var(--control-height)" className="bone-box" />
    </div>
  </div>
);
