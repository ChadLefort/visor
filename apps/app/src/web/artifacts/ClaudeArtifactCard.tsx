import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';
import { Button } from '@visor/ui/controls/controls';
import { ExternalLink, FileCode2, Globe } from 'lucide-react';
import type * as React from 'react';
import { createContext, use } from 'react';
import { Link } from 'react-aria-components';

import './assets/artifacts.css';

type ClaudeArtifactsContextValue = {
  artifacts: readonly ClaudeArtifact[];
  onOpen?: (artifact: ClaudeArtifact) => void;
};

const ClaudeArtifactsContext = createContext<ClaudeArtifactsContextValue | undefined>(undefined);

type ClaudeArtifactsProviderProps = ClaudeArtifactsContextValue & {
  children: React.ReactNode;
};

export const ClaudeArtifactsProvider: React.FC<ClaudeArtifactsProviderProps> = ({
  artifacts,
  onOpen,
  children,
}) => <ClaudeArtifactsContext value={{ artifacts, onOpen }}>{children}</ClaudeArtifactsContext>;

type ClaudeArtifactCardBodyProps = {
  title: string;
  inPane: boolean;
};

const ClaudeArtifactCardBody: React.FC<ClaudeArtifactCardBodyProps> = ({ title, inPane }) => (
  <>
    <span className="artifact-card-icon" aria-hidden="true">
      <FileCode2 size={20} />
    </span>
    <span className="artifact-card-text">
      <strong>{title}</strong>
      <span>claude.ai</span>
    </span>
    {inPane ? (
      <Globe size={15} className="artifact-card-action" aria-hidden="true" />
    ) : (
      <ExternalLink size={15} className="artifact-card-action" aria-hidden="true" />
    )}
  </>
);

type ClaudeArtifactCardProps = {
  artifact: ClaudeArtifact;
};

export const ClaudeArtifactCard: React.FC<ClaudeArtifactCardProps> = ({ artifact }) => {
  const context = use(ClaudeArtifactsContext);
  const shown = context?.artifacts.find((item) => item.id === artifact.id) ?? artifact;
  const openInPane = context?.onOpen;

  if (openInPane) {
    return (
      <Button
        className="artifact-card"
        onPress={() => openInPane(shown)}
        aria-label={`Open ${shown.title} in browser pane`}
      >
        <ClaudeArtifactCardBody title={shown.title} inPane />
      </Button>
    );
  }

  return (
    <Link
      className="artifact-card"
      href={shown.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${shown.title} on claude.ai`}
    >
      <ClaudeArtifactCardBody title={shown.title} inPane={false} />
    </Link>
  );
};
