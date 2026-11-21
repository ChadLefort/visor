import type { CopilotUsageSources } from '@visor/shared/models/provider-usage';
import { toast } from '@visor/ui/toast';
import { Building2, Check, User } from 'lucide-react';
import type { FC } from 'react';
import { Header, MenuItem, MenuSection, Text } from 'react-aria-components';

import { useChooseCopilotUsage, useCopilotUsageSources } from './api';

const PERSONAL = 'personal';

const organizationKey = (login: string) => `org:${login}`;

// What an organization's row says: whose login reads its pool, or why it can't.
const organizationNote = (readable: boolean) =>
  readable
    ? 'Uses your GitHub CLI login'
    : 'Needs a GitHub CLI login as its owner or billing manager';

// Why no organization is listed, when the GitHub CLI couldn't say.
const GITHUB_NOTES: Record<Exclude<CopilotUsageSources['github'], 'ready'>, string> = {
  'signed-out': 'Run gh auth login to read an organization’s credits',
  unavailable: 'Couldn’t list them with your GitHub CLI login',
};

type Row = { login: string; readable: boolean };

// The chosen organization stays listed while GitHub can't confirm it, so it shows as chosen.
const organizationRows = (sources?: CopilotUsageSources): Row[] => {
  const listed = sources?.organizations ?? [];
  const chosen = sources?.organization;

  return chosen && !listed.some(({ login }) => login === chosen)
    ? [{ login: chosen, readable: true }, ...listed]
    : listed;
};

type OptionProps = {
  id: string;
  label: string;
  note: string;
  icon: typeof User;
  isDisabled?: boolean;
  onAction: () => void;
};

const Option: FC<OptionProps> = ({ id, label, note, icon: Icon, isDisabled, onAction }) => (
  <MenuItem id={id} textValue={label} isDisabled={isDisabled} onAction={onAction}>
    {({ isSelected }) => (
      <>
        {isSelected ? (
          <Check size={16} aria-hidden="true" />
        ) : (
          <Icon size={16} aria-hidden="true" />
        )}
        <Text slot="label">{label}</Text>
        <Text slot="description">{note}</Text>
      </>
    )}
  </MenuItem>
);

/**
 * Copilot's row menu: whether usage comes from the owner's own seat or the included credits an
 * organization pools, which only a GitHub CLI login can read.
 */
export const CopilotUsageSection: FC = () => {
  const sources = useCopilotUsageSources();
  const choose = useChooseCopilotUsage();
  const chosen = choose.isPending ? choose.variables : sources.data?.organization;
  const rows = organizationRows(sources.data);
  const github = sources.data?.github;

  const pick = (organization: string | null) => {
    if (organization === (sources.data?.organization ?? null)) return;

    choose.mutate(organization, {
      onSuccess: () =>
        toast.success(
          organization
            ? `Copilot usage now comes from ${organization}`
            : 'Copilot usage now comes from your own seat',
        ),
      onError: (error) => toast.error('Couldn’t change where Copilot usage comes from', { error }),
    });
  };

  return (
    <MenuSection
      selectionMode="single"
      selectedKeys={
        sources.data || choose.isPending ? [chosen ? organizationKey(chosen) : PERSONAL] : []
      }
    >
      <Header>Usage from</Header>
      <Option
        id={PERSONAL}
        label="Personal"
        note="Your own Copilot seat"
        icon={User}
        onAction={() => pick(null)}
      />
      {rows.map(({ login, readable }) => (
        <Option
          key={login}
          id={organizationKey(login)}
          label={login}
          note={organizationNote(readable)}
          icon={Building2}
          isDisabled={!readable}
          onAction={() => pick(login)}
        />
      ))}
      {sources.isPending && (
        <MenuItem id="loading" textValue="Finding organizations" isDisabled>
          <Building2 size={16} aria-hidden="true" />
          <Text slot="label">Finding organizations…</Text>
        </MenuItem>
      )}
      {(sources.isError || (github && github !== 'ready')) && (
        <MenuItem id="github" textValue="Organizations" isDisabled>
          <Building2 size={16} aria-hidden="true" />
          <Text slot="label">Organizations</Text>
          <Text slot="description">
            {GITHUB_NOTES[github === 'signed-out' ? 'signed-out' : 'unavailable']}
          </Text>
        </MenuItem>
      )}
    </MenuSection>
  );
};
