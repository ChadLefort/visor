import { resourceContainers } from '@visor/shared/chats/resources';
import type { resourceLinks } from '@visor/shared/chats/resources';
import type { Ticket } from '@visor/shared/chats/ticket';
import { CopyButton } from '@visor/ui/controls/controls';
import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown, Container, ExternalLink, Smartphone } from 'lucide-react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { isGithubUrl } from '~/web/github/links';

import { usePhone } from './phone';
import { useResourceLinks } from './resources';

type UrlsProps = { ticket: Ticket };

const Urls: React.FC<UrlsProps> = ({ ticket }) => {
  const links = useResourceLinks(ticket);
  const phone = usePhone(ticket);
  const [only] = links;

  if (!only) return null;

  if (links.length === 1 && phone.clients.length === 0) {
    return (
      <a
        className="button header-link resource-link"
        href={only.target}
        target="_blank"
        rel="noopener noreferrer"
        title={only.target}
      >
        {isGithubUrl(only.target) ? (
          <GithubIcon size={15} />
        ) : (
          <ExternalLink size={15} aria-hidden="true" />
        )}
        <span>{only.title}</span>
        {isGithubUrl(only.target) && <ExternalLink size={14} aria-hidden="true" />}
      </a>
    );
  }

  return <ResourceMenu links={links} {...phone} />;
};

type ResourceMenuProps = ReturnType<typeof usePhone> & { links: ReturnType<typeof resourceLinks> };

const ResourceMenu: React.FC<ResourceMenuProps> = ({ links, clients, change, open }) => (
  <>
    <MenuTrigger>
      <Button className="button header-link">
        <ExternalLink size={15} aria-hidden="true" />
        Links
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <ResponsivePopover title="Links" className="run-actions-popover" placement="bottom end">
        <Menu className="run-actions-menu resource-menu" aria-label="Links">
          {links.map((link) => (
            <MenuItem
              key={link.target}
              id={link.target}
              textValue={link.title}
              className="menu-option-plain"
              href={link.target}
              target="_blank"
              rel="noopener noreferrer"
            >
              {isGithubUrl(link.target) ? (
                <GithubIcon size={15} />
              ) : (
                <ExternalLink size={15} aria-hidden="true" />
              )}
              <Text slot="label">
                {link.title}
                {isGithubUrl(link.target) && <ExternalLink size={14} aria-hidden="true" />}
              </Text>
              <Text slot="description">{link.target}</Text>
            </MenuItem>
          ))}
          {clients.map(({ service }) => (
            <MenuItem
              key={`phone:${service}`}
              id={`phone:${service}`}
              textValue={`Open ${service} on phone`}
              aria-label={`Open ${service} on phone`}
              className="menu-option-plain"
              isDisabled={change.isPending}
              onAction={() => open(service)}
            >
              <Smartphone size={15} aria-hidden="true" />
              <Text slot="label">Open on phone</Text>
              <Text slot="description">{service}</Text>
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  </>
);

export const ResourceLinks: React.FC<{ ticket: Ticket }> = ({ ticket }) => (
  <>
    <Urls ticket={ticket} />
    {resourceContainers(ticket).map((container) => (
      <span className="badge container-chip" title={container.target} key={container.target}>
        <Container size={15} aria-hidden="true" />
        <span>{container.title}</span>
        <CopyButton label={`Copy ${container.target}`} value={container.target} />
      </span>
    ))}
  </>
);
