import { Bone, lineWidth, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC } from 'react';

export const SettingsSkeleton: FC = () => (
  <div className="settings-form" {...skeleton('Loading settings')}>
    {[0, 1].map((index) => (
      <section key={index} className="settings-section" style={wave(index * 4)}>
        <h2 className="settings-skeleton-title">
          <Bone width={lineWidth(index)} />
        </h2>
        <p className="settings-section-description">
          <Bone width={lineWidth(index + 2)} />
        </p>
        <div className="settings-model-controls">
          {[0, 1].map((field) => (
            <div key={field} className="field" data-setting-field>
              <Bone width={field ? 70 : 110} />
              <Bone height={40} className="bone-field" />
            </div>
          ))}
        </div>
        <div className="settings-skeleton-switch">
          <span className="settings-switch-label" data-setting-label>
            <Bone width={140} />
            <Bone width="78%" />
          </span>
          <Bone width={44} height={24} />
        </div>
      </section>
    ))}
  </div>
);
