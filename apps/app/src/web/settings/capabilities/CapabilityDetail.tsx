import { IconButton } from '@visor/ui/controls/controls';
import { Switch } from '@visor/ui/controls/Switch';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Lock, X } from 'lucide-react';
import { useId } from 'react';
import type { FC } from 'react';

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
          <Switch
            aria-label={item.name}
            isSelected={item.on}
            isDisabled={disabled}
            onChange={(on) => onToggle(item.name, on)}
            className="capability-detail-switch"
          >
            <span aria-hidden="true">{item.on ? 'On' : 'Off'}</span>
          </Switch>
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
