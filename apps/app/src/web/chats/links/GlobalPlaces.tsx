import { Check, Folder, FolderOpen } from 'lucide-react';
import type { FC } from 'react';
import { Header, Menu, MenuItem, MenuSection, Text } from 'react-aria-components';
import { useStore } from 'zustand';

import { repositoryName } from '@/web/repositories/RepositoryPicker';

import { recentFolders } from './folders';
import type { Place } from './useNewChatLinks';

type FolderRowProps = { path: string; label: string; isSelected: boolean };

const FolderRow: FC<FolderRowProps> = ({ path, label, isSelected }) => (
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

// No folder, the folders chats here worked in lately, or another one the owner chooses.
export const GlobalPlaces: FC<GlobalPlacesProps> = ({ place, onChange, onChoose }) => {
  const recent = useStore(recentFolders);
  const chosen = place.kind === 'chosen' ? place : undefined;
  const labels = { ...recent.labels, ...(chosen ? { [chosen.path]: chosen.label } : {}) };

  const folders = [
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
        aria-label="No folder"
        selectionMode="single"
        selectedKeys={chosen ? [] : ['folder']}
      >
        <MenuItem id="folder" textValue="No folder">
          {({ isSelected }) => (
            <>
              <Folder size={16} aria-hidden="true" />
              <Text slot="label">No folder</Text>
              {isSelected && <Check size={16} className="where-check" aria-hidden="true" />}
            </>
          )}
        </MenuItem>
      </MenuSection>
      {folders.length > 0 && (
        <MenuSection selectionMode="single" selectedKeys={chosen ? [`chosen:${chosen.path}`] : []}>
          <Header>Recent folders</Header>
          {folders.map((path) => (
            <MenuItem key={path} id={`chosen:${path}`} textValue={path}>
              {({ isSelected }) => (
                <FolderRow path={path} label={labels[path] ?? path} isSelected={isSelected} />
              )}
            </MenuItem>
          ))}
        </MenuSection>
      )}
      <MenuSection aria-label="Another folder">
        <MenuItem id="choose" textValue="Choose folder">
          <FolderOpen size={16} aria-hidden="true" />
          <Text slot="label">Choose folder…</Text>
        </MenuItem>
      </MenuSection>
    </Menu>
  );
};
