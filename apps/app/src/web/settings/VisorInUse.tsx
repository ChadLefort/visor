import { useQuery } from '@tanstack/react-query';
import {
  CLI_CAPABILITIES_VERSION,
  type CliCapabilities,
  type CliCapability,
} from '@visor/shared/cli-capabilities';
import { SquareTerminal } from 'lucide-react';
import { type FC, useId } from 'react';

import type { CliInUse } from '@/server/cli/executable';
import { installedToolsOptions } from '@/web/data/installed-tools';

import { VisorInUseBones } from './ProjectSkeleton';
import { SettingsPanel } from './SettingsPanel';

const OFFERS: Record<CliCapability, string> = {
  workspaces: 'Workspaces',
  deploy: 'Deploys',
  'environment-check': 'Environment check',
  phone: 'Phone',
  'mcp-bridge': 'Agent tools',
};

const SOURCES = { bundled: 'Bundled with Visor', checkout: "This checkout's build" };

// The CLI's own name when it gives one; otherwise its id, read as a name.
const cliName = (answer: CliCapabilities) => {
  if (answer.status !== 'ready') return 'Visor CLI';

  const { id, name } = answer.cli;

  if (name) return name;

  return id === 'default' ? 'Visor' : `${id[0]?.toUpperCase() ?? ''}${id.slice(1)}`;
};

// A home folder reads as ~, as a shell shows it.
const homeShortened = (path: string) => path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~');

/** A path whose middle gives way first, so its file's name always shows. */
const CliPath: FC<{ path: string }> = ({ path }) => {
  const short = homeShortened(path);
  const cut = short.lastIndexOf('/') + 1;

  return (
    <span className="cli-path">
      <span className="cli-path-folder">{short.slice(0, cut)}</span>
      <span className="cli-path-file">{short.slice(cut)}</span>
    </span>
  );
};

const CliSource: FC<{ inUse: CliInUse }> = ({ inUse }) =>
  inUse.source === 'own' ? (
    <span className="cli-source">
      Yours, at <CliPath path={inUse.path} />
    </span>
  ) : (
    <span className="cli-source">{SOURCES[inUse.source]}</span>
  );

const CliOffers: FC<{ answer: CliCapabilities }> = ({ answer }) => {
  const label = useId();

  if (answer.status !== 'ready') return null;

  const offered = [...answer.capabilities.map((id) => OFFERS[id]), ...answer.others];

  if (!offered.length) return null;

  return (
    <span className="cli-offers" role="group" aria-labelledby={label}>
      <span id={label} className="cli-offers-label">
        Offers
      </span>
      {offered.map((offer) => (
        <span key={offer} className="badge">
          {offer}
        </span>
      ))}
    </span>
  );
};

// Why Visor uses none of what this visor offers beyond every visor's basics, if it doesn't.
const problemOf = (inUse: CliInUse, answer: CliCapabilities) => {
  if (inUse.problem) return inUse.problem;

  if (answer.status === 'unsupported')
    return `It answers capabilities version ${answer.version}, and this Visor reads version ${CLI_CAPABILITIES_VERSION}, so none of its extras appear until one of them is updated.`;

  if (answer.status === 'missing')
    return "It didn't answer visor capabilities, so none of its extras appear.";

  return undefined;
};

/** Which Visor CLI Visor runs, what it offers, and why Visor can't use it when it can't. */
export const VisorInUse: FC = () => {
  const tools = useQuery(installedToolsOptions);
  const visor = tools.data?.visor;

  if (tools.isPending) return <VisorInUseBones />;

  if (!visor) return null;

  const { inUse, capabilities: answer } = visor;
  const problem = problemOf(inUse, answer);

  return (
    <SettingsPanel
      title="Visor CLI"
      toolbar={
        <span className="settings-panel-count" data-setting-id="projects.cli">
          Visor CLI
        </span>
      }
    >
      <ul className="repository-list">
        <li className="cli-row" title={inUse.source === 'own' ? inUse.path : undefined}>
          <SquareTerminal size={16} aria-hidden="true" />
          <span className="cli-about">
            <span className="cli-title">
              <span className="cli-name">{cliName(answer)}</span>
              {answer.status === 'ready' && (
                <span className="cli-version">{answer.cli.version}</span>
              )}
            </span>
            <CliSource inUse={inUse} />
            <CliOffers answer={answer} />
          </span>
        </li>
      </ul>
      {problem && (
        <p className="notice notice-warning" role="status">
          {problem}
        </p>
      )}
    </SettingsPanel>
  );
};
