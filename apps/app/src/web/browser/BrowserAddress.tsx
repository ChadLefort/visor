import { typedDestination } from '@visor/shared/browser/search-engine';
import { IconButton, Input } from '@visor/ui/controls/controls';
import { ArrowLeft, ArrowRight, RotateCw, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import type { FC, RefObject } from 'react';
import { ComboBox, Form, ListBox, ListBoxItem, Popover, ToggleButton } from 'react-aria-components';

import { Favicon } from './Favicon';
import { addressHistory, matchingVisits } from './history';
import type { Visit } from './history';
import { useSearchEngine } from './search/use-search-engine';

const AddressSuggestions: FC = () => (
  <Popover className="popover browser-history" placement="bottom start">
    <ListBox<Visit> aria-label="Visited pages">
      {(visit) => (
        <ListBoxItem id={visit.url} textValue={visit.url} className="browser-history-item">
          <Favicon url={visit.favicon} size={16} />
          <span className="browser-history-title">{visit.title || visit.url}</span>
          {visit.title && <span className="browser-history-url">{visit.url}</span>}
        </ListBoxItem>
      )}
    </ListBox>
  </Popover>
);

type NavigationProps = {
  onBack: () => void;
  onForward: () => void;
  onReload?: () => void;
};

const NavigationButtons: FC<NavigationProps> = ({ onBack, onForward, onReload }) => (
  <>
    <IconButton placement="top" label="Back" onPress={onBack}>
      <ArrowLeft size={17} />
    </IconButton>
    <IconButton placement="top" label="Forward" onPress={onForward}>
      <ArrowRight size={17} />
    </IconButton>
    <IconButton placement="top" label="Reload" isDisabled={!onReload} onPress={onReload}>
      <RotateCw size={16} />
    </IconButton>
  </>
);

type NewTabBarProps = Omit<NavigationProps, 'onReload'> & {
  customizing: boolean;
  onCustomizingChange: (customizing: boolean) => void;
};

export const NewTabBar: FC<NewTabBarProps> = ({
  customizing,
  onCustomizingChange,
  ...navigation
}) => (
  <div className="browser-navigation">
    <NavigationButtons {...navigation} />
    <span className="browser-new-tab">New tab</span>
    <ToggleButton
      className="button browser-customize"
      isSelected={customizing}
      onChange={onCustomizingChange}
    >
      <SlidersHorizontal size={16} aria-hidden="true" />
      Customize
    </ToggleButton>
  </div>
);

type BrowserAddressProps = NavigationProps & {
  url: string;
  field: RefObject<HTMLInputElement | null>;
  onNavigate: (url: string) => void;
};

const useAddressDraft = (url: string, onNavigate: BrowserAddressProps['onNavigate']) => {
  const engine = useSearchEngine();

  // BrowserPane keys this by url, so a new url remounts with a fresh draft.
  const [draft, setDraft] = useState(url);
  // Read once per address: the list only changes as pages are visited, which remounts this.
  const [visits] = useState(addressHistory);
  const suggestions = matchingVisits(visits, draft === url ? '' : draft, url);

  // The pane keeps the page it lands on, so a typed address that redirects isn't remembered.
  const go = (value: string) => {
    if (value.trim()) onNavigate(typedDestination(value, engine));
  };

  return { draft, setDraft, suggestions, go };
};

export const BrowserAddress: FC<BrowserAddressProps> = ({
  url,
  field,
  onNavigate,
  ...navigation
}) => {
  const { draft, setDraft, suggestions, go } = useAddressDraft(url, onNavigate);

  return (
    <Form
      className="browser-navigation"
      onSubmit={(event) => {
        event.preventDefault();
        go(draft);
      }}
    >
      <NavigationButtons {...navigation} />
      <ComboBox
        className="browser-address"
        aria-label="Browser address"
        allowsCustomValue
        menuTrigger="focus"
        inputValue={draft}
        onInputChange={setDraft}
        items={suggestions}
        onChange={(key) => {
          if (typeof key === 'string') go(key);
        }}
      >
        <Input
          ref={field}
          noPasswordManager
          placeholder="Search or enter an address"
          autoComplete="off"
          spellCheck={false}
          onKeyDown={(event) => {
            // The suggestions are open while the field has focus, and the list keeps Enter for
            // itself; with none highlighted, Enter goes to what was typed.
            if (
              event.key !== 'Enter' ||
              event.currentTarget.getAttribute('aria-activedescendant')
            ) {
              return;
            }

            event.preventDefault();
            go(draft);
          }}
        />
        <AddressSuggestions />
      </ComboBox>
    </Form>
  );
};
