import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import { FolderGit2, SquareTerminal } from 'lucide-react';
import type { FC } from 'react';

import { heightOf, useRememberedHeights } from '~/web/shared/remembered-heights';

import { useRememberedCount } from './remembered-counts';

/** The projects while the dashboard loads, a row for each one there was last time, as tall. */
export const ProjectRowBones: FC<{ editable: boolean }> = ({ editable }) => {
  const count = useRememberedCount('projects', 1);
  const heights = useRememberedHeights('settings:projects');

  if (!count) {
    return (
      <p className="repository-list-empty" {...skeleton('Loading projects')}>
        <Bone width="70%" />
      </p>
    );
  }

  return (
    <ul className="repository-list" {...skeleton('Loading projects')}>
      {range(count).map((index) => (
        <li key={index} style={{ ...wave(index), ...heightOf(heights, index) }}>
          <FolderGit2 size={16} aria-hidden="true" />
          <span className="repository-name">
            <Bone width={lineWidth(index + 8)} />
            <span className="repository-detail">
              <Bone width={lineWidth(index + 2)} />
            </span>
          </span>
          {editable && <Bone width={36} height={36} className="bone-box" />}
        </li>
      ))}
    </ul>
  );
};

/** The Visor CLI in use while it's read: its name and version, where it's from and what it offers. */
export const VisorInUseBones: FC = () => (
  <section className="settings-panel" {...skeleton('Reading the Visor CLI')}>
    <div className="settings-panel-toolbar">
      <span className="settings-panel-count">Visor CLI</span>
    </div>
    <ul className="repository-list">
      <li className="cli-row">
        <SquareTerminal size={16} aria-hidden="true" />
        <span className="cli-about">
          <span className="cli-title">
            <Bone width="9ch" />
          </span>
          <span className="cli-source">
            <Bone width="18ch" />
          </span>
          <span className="cli-offers">
            <span className="cli-offers-label">Offers</span>
            {range(2).map((index) => (
              <span key={index} className="badge">
                <Bone width="9ch" />
              </span>
            ))}
          </span>
        </span>
      </li>
    </ul>
  </section>
);
