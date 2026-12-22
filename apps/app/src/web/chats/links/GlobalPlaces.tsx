import type { Place } from '@visor/shared/chats/chat-place';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { Check, Folder, FolderOpen } from 'lucide-react';
import type { FC } from 'react';
import { Header, Menu, MenuItem, MenuSection, Text } from 'react-aria-components';
import { useStore } from 'zustand';

import { recentDirectories } from './directories';

type DirectoryRowProps = { path: string; label: string; isSelected: boolean };

const DirectoryRow: FC<DirectoryRowProps> = ({ path, label, isSelected }) => (
  <>
    <FolderOpen size={16} aria-hidden="true" />
    <Text slot="label">{repositoryName(path)}</Text>
    <Text slot="description" className="mono where-path">
      {label}
    </Text>
    {isSelected && <Check size={16} className="where-check" aria-hidden="true" />}
  </>
);

type GlobalPlacesProps = { place: Place; onChange: (place: Place) => void; onChoose: () => void };

export const GlobalPlaces: FC<GlobalPlacesProps> = ({ place, onChange, onChoose }) => {
  const recent = useStore(recentDirectories);
  const chosen = place.kind === 'chosen' ? place : undefined;
  const labels = { ...recent.labels, ...(chosen ? { [chosen.path]: chosen.label } : {}) };

  const directories = [
    ...(chosen && !recent.paths.includes(chosen.path) ? [chosen.path] : []),
    ...recent.paths,
  ];

  return (
    <Menu
      className="run-actions-menu where-menu"
      aria-label="Where Visor works"
      onAction={(key) => {
        const id = String(key);

        if (id === 'choose') onChoose();
        else if (id === 'folder') onChange({ kind: 'folder' });
        else {
          const path = id.slice('chosen:'.length);

          onChange({ kind: 'chosen', path, label: labels[path] ?? path });
        }
      }}
    >
      <MenuSection
        aria-label="No directory"
        selectionMode="single"
        selectedKeys={chosen ? [] : ['folder']}
      >
        <MenuItem id="folder" textValue="No directory">
          {({ isSelected }) => (
            <>
              <Folder size={16} aria-hidden="true" />
              <Text slot="label">No directory</Text>
              {isSelected && <Check size={16} className="where-check" aria-hidden="true" />}
            </>
          )}
        </MenuItem>
      </MenuSection>
      {directories.length > 0 && (
        <MenuSection selectionMode="single" selectedKeys={chosen ? [`chosen:${chosen.path}`] : []}>
          <Header>Recent directories</Header>
          {directories.map((path) => (
            <MenuItem key={path} id={`chosen:${path}`} textValue={path}>
              {({ isSelected }) => (
                <DirectoryRow path={path} label={labels[path] ?? path} isSelected={isSelected} />
              )}
            </MenuItem>
          ))}
        </MenuSection>
      )}
      <MenuSection aria-label="Another directory">
        <MenuItem id="choose" textValue="Choose directory">
          <FolderOpen size={16} aria-hidden="true" />
          <Text slot="label">Choose directory…</Text>
        </MenuItem>
      </MenuSection>
    </Menu>
  );
};
