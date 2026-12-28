import { artifactNote } from '@visor/shared/chats/artifacts';
import type { ArtifactSummary } from '@visor/shared/chats/artifacts';
import type * as React from 'react';
import { useState } from 'react';
import { Button } from 'react-aria-components';

import { ArtifactsContext, keepsVersion, useArtifacts } from './artifacts-context';
import type { ArtifactSelection } from './artifacts-context';
import { ArtifactViewer, KIND_ICONS } from './ArtifactViewer';
import { createOpenPages } from './open-pages';

export const ArtifactsProvider: React.FC<{
  ticketKey: string;
  artifacts: ArtifactSummary[];
  children: React.ReactNode;
}> = ({ ticketKey, artifacts, children }) => {
  const [selected, setSelected] = useState<ArtifactSelection>();
  const [pages] = useState(createOpenPages);

  return (
    <ArtifactsContext value={{ ticketKey, artifacts, open: setSelected, pages }}>
      {children}
      <ArtifactViewer
        ticketKey={ticketKey}
        artifacts={artifacts}
        selected={selected}
        onSelect={setSelected}
        onClose={() => setSelected(undefined)}
      />
    </ArtifactsContext>
  );
};

export const ArtifactCard: React.FC<{ id: string; title: string; version?: number }> = ({
  id,
  title,
  version,
}) => {
  const artifacts = useArtifacts();
  const found = artifacts?.artifacts.find((item) => item.id === id);
  const summary = keepsVersion(found, version) ? found : undefined;
  const kind = summary?.kind ?? 'html';
  const Icon = KIND_ICONS[kind];

  return (
    <Button
      className="artifact-card"
      isDisabled={!summary}
      onPress={() => artifacts?.open({ id })}
      aria-label={summary ? `Open ${title}` : `${title} (deleted)`}
    >
      <span className="artifact-card-icon" aria-hidden="true">
        <Icon size={20} />
      </span>
      <span className="artifact-card-text">
        <strong>{title}</strong>
        <span>{summary ? artifactNote(kind, version) : 'Deleted'}</span>
      </span>
    </Button>
  );
};
