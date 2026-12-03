import { cssVars } from '@visor/shared/appearance/css-vars';
import { Button } from '@visor/ui/controls/controls';
import type { IconComponent } from '@visor/ui/marks/BrandIcons';
import { ChevronDown } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Disclosure, DisclosurePanel, Heading } from 'react-aria-components';

type SetupOptionProps = {
  icon: IconComponent & { brandColor?: string };
  title: string;
  description: string;
  badge?: string;
  children: ReactNode;
};

export const SetupOption: FC<SetupOptionProps> = ({
  icon: Icon,
  title,
  description,
  badge,
  children,
}) => (
  <Disclosure className="setup-option">
    <Heading className="setup-option-heading">
      <Button slot="trigger" className="setup-option-trigger">
        <span
          className="setup-option-icon"
          data-branded={Icon.brandColor ? '' : undefined}
          style={Icon.brandColor ? cssVars({ '--brand': Icon.brandColor }) : undefined}
          aria-hidden="true"
        >
          <Icon size={22} />
        </span>
        <span className="setup-option-text">
          <span className="setup-option-title">
            {title}
            {badge && <span className="badge">{badge}</span>}
          </span>
          <span className="setup-option-description">{description}</span>
        </span>
        <ChevronDown className="setup-option-chevron" size={18} aria-hidden="true" />
      </Button>
    </Heading>
    <DisclosurePanel className="setup-option-panel">
      <div className="setup-option-body">{children}</div>
    </DisclosurePanel>
  </Disclosure>
);
