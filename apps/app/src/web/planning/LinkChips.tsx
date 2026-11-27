import { WebUrlSchema } from '@visor/shared/links';
import { Button, IconButton, Input } from '@visor/ui/controls';
import { PropertyChip } from '@visor/ui/PropertyChip';
import { Link2, X } from 'lucide-react';
import { type FC, type ReactNode, useContext, useState } from 'react';
import { Form, FormContext, OverlayTriggerStateContext, TextField } from 'react-aria-components';

import './assets/planning.css';

export type LinkChip = {
  id: string;
  label: string;
  icon: ReactNode;
  /** Where it stands, like a ticket's status, after its name. */
  detail?: ReactNode;
  /** What a screen reader hears for it, when its kind and state say more than the label. */
  name?: string;
  /** Opens what the link points at; one that's gone only shows its name. */
  onOpen?: () => void;
  /** A web page, opened in a new tab. */
  href?: string;
};

type LinkChipsProps = {
  label: string;
  links: LinkChip[];
  /** Chips before the links, like where a new chat works. */
  leading?: ReactNode;
  /** The one picker that adds a link, as a chip of its own. */
  picker: ReactNode;
  disabled: boolean;
  onRemove: (id: string) => void;
};

type ChipKey = { key: string; currentTarget: EventTarget | null; preventDefault: () => void };

// Backspace or Delete on a chip removes it, and focus moves to the chip before it, or else after.
const removeKey = (event: ChipKey, remove: () => void) => {
  if (event.key !== 'Backspace' && event.key !== 'Delete') return;

  const chip =
    event.currentTarget instanceof Element ? event.currentTarget.closest('.link-chip') : null;

  const neighbor = chip?.previousElementSibling ?? chip?.nextElementSibling;
  const control = neighbor?.matches('a, button') ? neighbor : neighbor?.querySelector('a, button');

  event.preventDefault();

  if (control instanceof HTMLElement) control.focus();

  remove();
};

const ChipContent: FC<{ link: LinkChip }> = ({ link }) => (
  <>
    {link.icon}
    <span>{link.label}</span>
    {link.detail}
  </>
);

type ChipOpenProps = { link: LinkChip; onKeyDown?: (event: ChipKey) => void };

const ChipOpen: FC<ChipOpenProps> = ({ link, onKeyDown }) => {
  if (link.href)
    return (
      <a
        className="link-chip-open"
        href={link.href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={link.name}
        onKeyDown={onKeyDown}
      >
        <ChipContent link={link} />
      </a>
    );

  if (link.onOpen)
    return (
      <Button
        className="link-chip-open"
        onPress={link.onOpen}
        aria-label={link.name}
        onKeyDown={onKeyDown}
      >
        <ChipContent link={link} />
      </Button>
    );

  return (
    <span className="link-chip-open">
      <ChipContent link={link} />
    </span>
  );
};

/** What an item links to, as chips to open or remove, with a chip to add another. */
export const LinkChips: FC<LinkChipsProps> = ({
  label,
  links,
  leading,
  picker,
  disabled,
  onRemove,
}) => (
  <div className="filter-chips link-chips" role="group" aria-label={label}>
    {leading}
    {links.map((link) => {
      const onKeyDown = disabled
        ? undefined
        : (event: ChipKey) => removeKey(event, () => onRemove(link.id));

      return (
        <span key={link.id} className="filter-chip link-chip">
          <ChipOpen link={link} onKeyDown={onKeyDown} />
          <IconButton
            label={`Remove link to ${link.name ?? link.label}`}
            className="link-chip-remove"
            isDisabled={disabled}
            onPress={() => onRemove(link.id)}
            onKeyDown={onKeyDown}
          >
            <X size={14} aria-hidden="true" />
          </IconButton>
        </span>
      );
    })}
    {picker}
  </div>
);

export const WebLinkChip: FC<{ onAdd: (url: string) => void; isDisabled: boolean }> = ({
  onAdd,
  isDisabled,
}) => {
  return (
    <PropertyChip label="Web link" icon={<Link2 size={15} />} isDisabled={isDisabled}>
      <WebLinkForm onAdd={onAdd} />
    </PropertyChip>
  );
};

// Enter or Add link adds it and closes the popover, so focus goes back to its chip. The form is
// its own: the popover sits in a portal, and its submit mustn't reach the item's form around it.
const WebLinkForm: FC<{ onAdd: (url: string) => void }> = ({ onAdd }) => {
  const [url, setUrl] = useState('');
  const popover = useContext(OverlayTriggerStateContext);
  const valid = WebUrlSchema.safeParse(url.trim()).success;

  return (
    <FormContext.Provider value={null}>
      <Form
        className="web-link-form"
        validationBehavior="aria"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();

          if (!valid) return;

          onAdd(url.trim());
          setUrl('');
          popover?.close();
        }}
      >
        <TextField className="field" value={url} onChange={setUrl} aria-label="Web link">
          <Input placeholder="https://" />
        </TextField>
        <Button className="button" type="submit" isDisabled={!valid}>
          Add link
        </Button>
      </Form>
    </FormContext.Provider>
  );
};
