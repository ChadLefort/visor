import { Input } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Search } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { SearchField } from 'react-aria-components';

type PanelFilterProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** What the empty field says, when it isn't Filter and the label. */
  placeholder?: string;
};

export const PanelFilter: FC<PanelFilterProps> = ({ label, value, onChange, placeholder }) => (
  <SearchField
    className="settings-panel-filter"
    aria-label={`Filter ${label.toLowerCase()}`}
    value={value}
    onChange={onChange}
  >
    <Search size={15} aria-hidden="true" />
    <Input noPasswordManager placeholder={placeholder ?? `Filter ${label.toLowerCase()}`} />
  </SearchField>
);

type SettingsPanelProps = { title: string; toolbar: ReactNode; children: ReactNode };

export const SettingsPanel: FC<SettingsPanelProps> = ({ title, toolbar, children }) => (
  <section className="settings-panel" aria-label={title}>
    <div
      className="settings-panel-toolbar field-ring"
      {...{ [VIM.pane]: true, [VIM.controls]: true }}
    >
      {toolbar}
    </div>
    {children}
  </section>
);
