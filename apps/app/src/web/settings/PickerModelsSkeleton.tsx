import { Bone, range, skeleton, wave } from '@visor/ui/Skeleton';
import { Search } from 'lucide-react';
import type { FC } from 'react';

import { heightOf, useRememberedHeights } from '@/web/shared/remembered-heights';

import { useRememberedCount } from './remembered-counts';
import { InlineBone } from './SettingsBones';

// Anthropic, OpenAI and GitHub Copilot, the sign-ins setup offers first.
const USUAL_PROVIDERS = 3;

/**
 * The providers while their models load: the filter, and each provider as it showed last time, or
 * on All models with its one line, as a new install shows them.
 */
export const PickerModelsBones: FC = () => {
  const count = useRememberedCount('pickerProviders', USUAL_PROVIDERS);
  const heights = useRememberedHeights('settings:picker-providers');

  return (
    <section className="settings-panel" {...skeleton('Reading models')}>
      <div className="settings-panel-toolbar">
        <span className="settings-panel-filter">
          <Search size={15} aria-hidden="true" />
          <input disabled aria-hidden="true" placeholder="Find a model…" />
        </span>
      </div>
      <div className="picker-providers">
        {range(count).map((index) => (
          <div
            key={index}
            className="picker-provider"
            style={{ ...wave(index), ...heightOf(heights, index) }}
          >
            <div className="picker-provider-head">
              <span className="picker-provider-name">
                <Bone width={16} height={16} />
                <InlineBone chars={9} />
              </span>
              <span className="settings-panel-count">
                <InlineBone chars={2} /> of <InlineBone chars={2} /> shown
              </span>
              <span className="segmented">
                <span className="segment">All models</span>
                <span className="segment">Only chosen</span>
              </span>
            </div>
            <p className="picker-provider-rule">
              Every model, including ones <InlineBone chars={9} /> adds later.
            </p>
          </div>
        ))}
      </div>
    </section>
  );
};
