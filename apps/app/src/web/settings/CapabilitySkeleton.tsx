import { Bone, range, skeleton, wave } from '@visor/ui/Skeleton';
import { Search } from 'lucide-react';
import type { FC } from 'react';

import { heightOf, useRememberedHeights } from '@/web/shared/remembered-heights';

import { useRememberedCount } from './remembered-counts';
import { InlineBone } from './SettingsBones';

// How many each list usually has: Visor's own tools, a few skills and no MCP servers, and how
// many of them load on demand, whose tag makes a row a pixel taller.
const USUAL = { tools: 63, skills: 13, mcpServers: 0 };
const USUAL_ON_DEMAND = { tools: 39, skills: 0, mcpServers: 0 };

type CapabilityListBonesProps = {
  label: string;
  list: keyof typeof USUAL;
  /** The views past All, On and Off its list usually offers, like On demand. */
  views?: readonly string[];
};

// A row's name and description, as long as names and descriptions run.
const nameChars = (index: number) => 9 + ((index * 7) % 13);
const detailChars = (index: number) => 18 + ((index * 11) % 26);

/**
 * A capability list while it loads: its filter, views and count in the bar, and a row for each
 * one it had last time, each as tall. With none, the line its empty list says, as a bone.
 */
export const CapabilityListBones: FC<CapabilityListBonesProps> = ({ label, list, views = [] }) => {
  const count = useRememberedCount(list, USUAL[list]);
  const onDemand = useRememberedCount(`${list}:onDemand`, USUAL_ON_DEMAND[list]);
  const heights = useRememberedHeights(`settings:${label}`);

  if (!count)
    return (
      <p
        className="settings-section-description settings-lines"
        {...skeleton(`Reading ${label.toLowerCase()}`)}
      >
        <Bone width="40%" />
      </p>
    );

  return (
    <section className="settings-panel" {...skeleton(`Reading ${label.toLowerCase()}`)}>
      <div className="settings-panel-toolbar">
        <span className="settings-panel-filter">
          <Search size={15} aria-hidden="true" />
          <input disabled aria-hidden="true" placeholder={`Filter ${label.toLowerCase()}`} />
        </span>
        <span className="segmented">
          {['All', 'On', 'Off', ...views].map((view) => (
            <span key={view} className="segment">
              {view}{' '}
              <span className="segment-count">
                <InlineBone chars={2} />
              </span>
            </span>
          ))}
        </span>
        <span className="settings-panel-count">
          <InlineBone chars={2} /> of <InlineBone chars={2} /> on
        </span>
      </div>
      <ul className="capability-list">
        {range(count).map((index) => (
          <li key={index} style={{ ...wave(index % 12), ...heightOf(heights, index) }}>
            <div className="switch capability-switch">
              <span className="settings-switch-label">
                <strong className="mono">
                  <span className="capability-name">
                    <InlineBone chars={nameChars(index)} />
                  </span>
                  {index >= count - onDemand && (
                    <span className="capability-tag">
                      <InlineBone chars={7} />
                    </span>
                  )}
                  {list !== 'mcpServers' && (
                    <span className="capability-tokens">
                      <InlineBone chars={9} />
                    </span>
                  )}
                </strong>
                <span>
                  <InlineBone chars={detailChars(index)} />
                </span>
              </span>
              <Bone width={36} height={20} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};
