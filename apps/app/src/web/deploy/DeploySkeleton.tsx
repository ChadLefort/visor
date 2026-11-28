import { Bone, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronDown, Rocket } from 'lucide-react';
import type { FC } from 'react';

import { ButtonBone } from '~/web/panels/PageSkeletons';

import './assets/deploy.css';

// The usual targets: three places to deploy and five apps, each chip about as wide as its name.
const ENVS = [40, 56, 24];
const APPS = [24, 28, 48, 72, 48];

/** The chips a step offers, before visor names them. */
const ChipBones: FC<{ widths: number[]; icons: boolean }> = ({ widths, icons }) => (
  <div className="filter-chips">
    {widths.map((width, index) => (
      // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Bones have nothing else to tell them apart.
      <span key={index} className="filter-chip" style={wave(index)}>
        {icons && <Bone width={14} height={14} className="bone-icon" />}
        <Bone width={width} />
      </span>
    ))}
  </div>
);

/** A line of a card that reads its contents from visor, like Recent deploys while they load. */
export const DeployLineBone: FC<{ label: string }> = ({ label }) => (
  <p className="deploy-plan-empty" {...skeleton(label)}>
    <Bone width="38%" />
  </p>
);

/**
 * Deploy before visor answers with its targets: the form's steps with their fixed words, chips for
 * the places and apps, the plan as it starts out, and Recent deploys.
 */
export const DeploySkeleton: FC = () => (
  <div className="page-skeleton" {...skeleton('Reading tags from visor')}>
    <div className="deploy-layout">
      <div className="page-card deploy-form">
        <section className="deploy-step">
          <h2>Environments</h2>
          <ChipBones widths={ENVS} icons={false} />
        </section>
        <section className="deploy-step">
          <h2>Releases</h2>
          <p className="panel-muted">
            Each app goes out from one tag. Add another tag to ship some apps from a different
            release.
          </p>
          <ul className="deploy-releases">
            <li className="deploy-release">
              <div className="deploy-release-heading">
                <span className="deploy-tag-trigger">
                  <Bone width={14} height={14} className="bone-icon" />
                  <span className="mono">
                    <Bone width={44} />
                  </span>
                  <ChevronDown size={15} aria-hidden="true" />
                </span>
              </div>
              <ChipBones widths={APPS} icons />
            </li>
          </ul>
          <ButtonBone label="Add another tag" icon className="text-button" />
        </section>
      </div>
      <aside className="page-card deploy-plan">
        <header className="page-card-heading deploy-plan-heading">
          <Rocket size={16} aria-hidden="true" />
          <h2>Plan</h2>
          <ButtonBone label="Deploy" icon className="button button-primary deploy-start" />
        </header>
        <p className="deploy-plan-empty">
          Choose where it goes, a tag and its apps, and the workflows visor would start show here,
          one column for each environment.
        </p>
      </aside>
    </div>
    <section className="page-card deploy-recent">
      <header className="page-card-heading">
        <h2>Recent deploys</h2>
      </header>
      <p className="deploy-plan-empty">
        <Bone width="38%" />
      </p>
    </section>
  </div>
);
