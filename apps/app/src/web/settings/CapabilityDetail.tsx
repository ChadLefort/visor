import { IconButton } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Lock, X } from 'lucide-react';
import { useId } from 'react';
import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import type { CapabilityItem } from './capability-list';

const About: FC<{ item: CapabilityItem }> = ({ item }) => (
  <>
    {item.description && <p className="capability-detail-description">{item.description}</p>}
    <dl className="capability-facts">
      {item.facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  </>
);

type DetailProps = {
  item: CapabilityItem;
  disabled: boolean;
  onToggle: (name: string, on: boolean) => void;
  onClose: () => void;
};

export const CapabilityDetail: FC<DetailProps> = ({ item, disabled, onToggle, onClose }) => {
  const title = useId();

  return (
    <section
      className="capability-detail"
      aria-labelledby={title}
      // Settings' page is an article, whose sections aren't panes by their structure.
      {...{ [VIM.pane]: true }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) onClose();
      }}
    >
      <header className="capability-detail-head">
        <h3 id={title} className="mono">
          {item.name}
        </h3>
        {item.lock ? undefined : (
          <SwitchField
            aria-label={item.name}
            isSelected={item.on}
            isDisabled={disabled}
            onChange={(on) => onToggle(item.name, on)}
          >
            <SwitchButton className="switch capability-detail-switch">
              <span aria-hidden="true">{item.on ? 'On' : 'Off'}</span>
              <span className="switch-track" aria-hidden="true" />
            </SwitchButton>
          </SwitchField>
        )}
        <IconButton label="Close" onPress={onClose}>
          <X size={18} aria-hidden="true" />
        </IconButton>
      </header>
      {item.lock && (
        <p className="capability-detail-lock">
          <Lock size={16} aria-hidden="true" />
          {item.lock.note}
        </p>
      )}
      <About item={item} />
    </section>
  );
};

export const CapabilityInlineDetail: FC<{ item: CapabilityItem }> = ({ item }) => (
  <div className="capability-inline-detail">
    {item.lock && <p className="capability-detail-lock">{item.lock.note}</p>}
    <About item={item} />
  </div>
);
