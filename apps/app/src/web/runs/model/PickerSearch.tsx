import { keepDeleteKeys } from '@visor/ui/controls/autocomplete-keys';
import { Input, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { intoResultsPane, usePickerKeys } from '@visor/ui/vim/usePickerKeys';
import { Search, X } from 'lucide-react';
import type { FC } from 'react';
import { Button, Group, SearchField } from 'react-aria-components';

type PickerSearchProps = {
  thing: 'model' | 'session';
  query?: string;
  onChange?: (query: string) => void;
  onDismiss?: () => void;
};

export const PickerSearch: FC<PickerSearchProps> = ({ thing, query, onChange, onDismiss }) => {
  const isMobile = useIsMobile();
  const keys = usePickerKeys({ onClose: () => onDismiss?.() });

  return (
    <SearchField
      className="model-search-field"
      aria-label={`Search ${thing}s`}
      value={query}
      onChange={onChange}
      autoFocus={!isMobile}
      {...{ [VIM.pane]: true, [VIM.mode]: keys.mode }}
    >
      <Group className="model-search field-ring">
        <Search size={17} aria-hidden="true" />
        <Input
          noPasswordManager
          data-sheet-autofocus="false"
          placeholder={`Search ${thing}s…`}
          onFocusCapture={keys.onFocusCapture}
          onKeyDown={intoResultsPane('.model-list [role="row"]')}
          {...{ [VIM.paneFocus]: true }}
          onKeyDownCapture={(event) => {
            keepDeleteKeys(event);
            keys.onKeyDownCapture(event);

            if (event.key === 'Escape' && !event.isPropagationStopped() && onDismiss) {
              event.stopPropagation();
              onDismiss();
            }
          }}
        />
        <TooltipTrigger>
          <Button aria-label={`Clear ${thing} search`}>
            <X size={16} />
          </Button>
          <Tooltip>Clear {thing} search</Tooltip>
        </TooltipTrigger>
      </Group>
    </SearchField>
  );
};
