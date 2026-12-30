/* oxlint-disable react-doctor/only-export-components -- Kind icons and labels sit beside the viewer that defines them. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FILE_TREE_COMMAND_ID } from '@visor/editor/browser/file-tree';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { treeWidthOf } from '@visor/shared/appearance/sidebar-widths';
import { ARTIFACT_KIND_LABELS, artifactPath } from '@visor/shared/chats/artifacts';
import type { ArtifactKind, ArtifactSummary } from '@visor/shared/chats/artifacts';
import { SHELL_COMMANDS } from '@visor/shared/navigation/web-shell';
import { displayTime } from '@visor/shared/time/display-time';
import { call, errorText } from '@visor/ui/api';
import { useCommands } from '@visor/ui/commands/registry';
import { IconButton } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { ModalDialog } from '@visor/ui/dialogs/ModalDialog';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Bone, Lines, skeleton } from '@visor/ui/feedback/Skeleton';
import { preloadable } from '@visor/ui/preloadable';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import {
  Check,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  List,
  Network,
  PanelLeft,
  Shapes,
  Trash2,
  X,
} from 'lucide-react';
import type * as React from 'react';
import { Suspense, useEffect, useId, useRef, useState } from 'react';
import {
  Button,
  Heading,
  ListBox,
  ListBoxItem,
  Menu,
  MenuItem,
  MenuTrigger,
  Text,
} from 'react-aria-components';

import { conversation } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { useSidebarWidth } from '~/web/preferences/sidebar-widths';
import { ExpandedRail } from '~/web/shell/ExpandedNavigation';
import { useSidebarLayout } from '~/web/shell/useSidebarLayout';

import { artifactKey, fetchArtifact, useArtifactCheck } from './artifact-load';
import type { ArtifactSelection } from './artifacts-context';

import './assets/artifacts.css';

export const KIND_ICONS: Record<ArtifactKind, React.FC<{ size?: number }>> = {
  html: FileCode2,
  markdown: FileText,
  svg: Shapes,
  mermaid: Network,
};

const EXTENSIONS: Record<ArtifactKind, string> = {
  html: 'html',
  markdown: 'md',
  svg: 'svg',
  mermaid: 'html',
};

const Markdown = preloadable(() =>
  import('~/web/shared/markdown/Markdown').then((module) => module.Markdown),
);

const ReadingArtifactLines = () => (
  <>
    <h1>
      <Bone width="46%" />
    </h1>
    <p>
      <Lines count={3} />
    </p>
    <h2>
      <Bone width="30%" />
    </h2>
    <p>
      <Lines count={4} offset={3} />
    </p>
  </>
);

const ReadingArtifact = () => (
  <div className="artifact-document" {...skeleton('Reading the artifact')}>
    <ReadingArtifactLines />
  </div>
);

const ArtifactError: React.FC<{ error: Error; retry: () => void }> = ({ error, retry }) => (
  <div className="artifact-document" tabIndex={-1} {...{ [VIM.pane]: true }}>
    <ErrorNotice retry={retry}>{errorText(error)}</ErrorNotice>
  </div>
);

const focusDocumentIfUnfocused = (element: HTMLElement | null) => {
  if (!element) return;

  const active = document.activeElement;

  if (active?.closest('[role="alertdialog"]')) return;

  const dialog = element.closest('[role="dialog"]');

  if (!active || !dialog?.contains(active) || active === dialog) {
    element.focus({ preventScroll: true });
  }
};

const MarkdownArtifact: React.FC<{ src: string }> = ({ src }) => {
  const viewport = useRef<HTMLDivElement>(null);

  const text = useQuery({
    queryKey: artifactKey(src),
    queryFn: async ({ signal }) => (await fetchArtifact(src, signal)).text(),
    staleTime: Infinity,
  });

  useEffect(() => {
    if (text.data !== undefined) focusDocumentIfUnfocused(viewport.current);
  }, [text.data]);

  if (text.isPending) return <ReadingArtifact />;

  if (text.error) return <ArtifactError error={text.error} retry={() => void text.refetch()} />;

  return (
    <div ref={viewport} className="artifact-document" tabIndex={-1} {...{ [VIM.pane]: true }}>
      <Suspense
        fallback={
          <div {...skeleton('Reading the artifact')}>
            <ReadingArtifactLines />
          </div>
        }
      >
        <Markdown text={text.data} highlightCode />
      </Suspense>
    </div>
  );
};

type ArtifactViewerProps = {
  ticketKey: string;
  artifacts: ArtifactSummary[];
  selected?: ArtifactSelection;
  onSelect: (selection: ArtifactSelection) => void;
  onClose: () => void;
};

type ArtifactListProps = Pick<ArtifactViewerProps, 'artifacts' | 'onSelect'> & {
  id: string;
  selectedId: string;
};

const ArtifactList: React.FC<ArtifactListProps> = ({ id, artifacts, selectedId, onSelect }) => (
  <nav
    id={id}
    className="artifact-list"
    aria-label="Artifacts"
    {...{ [VIM.jump]: 'leader.go-sidebar' }}
  >
    <ListBox
      aria-label="Artifacts"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[selectedId]}
      onSelectionChange={(keys) => {
        if (keys === 'all') return;

        const [id] = keys;

        if (id) onSelect({ id: String(id) });
      }}
      items={artifacts}
    >
      {(item) => {
        const Icon = KIND_ICONS[item.kind];

        return (
          <ListBoxItem id={item.id} textValue={item.title} className="artifact-list-item">
            <Icon size={16} />
            <span className="artifact-list-title">{item.title}</span>
          </ListBoxItem>
        );
      }}
    </ListBox>
  </nav>
);

type ToolbarMenuProps<Id extends string | number> = {
  title: string;
  trigger: React.ReactElement;
  items: readonly { id: Id; text: string }[];
  selected?: Id;
  onPick: (id: Id) => void;
};

const ToolbarMenu = <Id extends string | number>({
  title,
  trigger,
  items,
  selected,
  onPick,
}: ToolbarMenuProps<Id>) => (
  <MenuTrigger>
    {trigger}
    <ResponsivePopover title={title} className="run-actions-popover">
      <Menu
        className="run-actions-menu"
        aria-label={title}
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={selected === undefined ? [] : [selected]}
      >
        {items.map(({ id, text }) => (
          <MenuItem
            key={id}
            id={id}
            textValue={text}
            onAction={() => {
              if (id !== selected) onPick(id);
            }}
          >
            <span className="menu-option-check" aria-hidden="true">
              {id === selected && <Check size={16} />}
            </span>
            <Text slot="label">{text}</Text>
          </MenuItem>
        ))}
      </Menu>
    </ResponsivePopover>
  </MenuTrigger>
);

type ArtifactVersionPickerProps = {
  artifact: ArtifactSummary;
  version?: number;
  onSelect: (selection: ArtifactSelection) => void;
};

const ArtifactVersionPicker: React.FC<ArtifactVersionPickerProps> = ({
  artifact: { id, versions },
  version: chosen,
  onSelect,
}) => {
  const version = chosen ?? versions[0];
  const name = (item?: number) => `Version ${item}${item === versions[0] ? ' (latest)' : ''}`;

  return (
    <ToolbarMenu
      title="Version"
      trigger={<Button className="button button-quiet artifact-version">{name(version)}</Button>}
      items={versions.map((item) => ({ id: item, text: name(item) }))}
      selected={version}
      onPick={(next) => onSelect({ id, version: next })}
    />
  );
};

type ArtifactToolbarProps = ArtifactVersionPickerProps & {
  artifacts: readonly ArtifactSummary[];
  src: string;
  onDelete: () => void;
};

const ArtifactToolbar: React.FC<ArtifactToolbarProps> = ({
  artifact,
  artifacts,
  version,
  src,
  onSelect,
  onDelete,
}) => (
  <header className="artifact-toolbar">
    <div className="artifact-heading">
      <Heading slot="title" title={artifact.title}>
        {artifact.title}
      </Heading>
      <span title={`${ARTIFACT_KIND_LABELS[artifact.kind]} · ${displayTime(artifact.updatedAt)}`}>
        {ARTIFACT_KIND_LABELS[artifact.kind]} · {displayTime(artifact.updatedAt)}
      </span>
    </div>
    {useIsMobile() && artifacts.length > 1 && (
      <ToolbarMenu
        title="Artifacts"
        trigger={
          <IconButton label="Show another artifact">
            <List size={18} />
          </IconButton>
        }
        items={artifacts.map(({ id, title }) => ({ id, text: title }))}
        selected={artifact.id}
        onPick={(id) => onSelect({ id })}
      />
    )}
    {artifact.versions.length > 1 && (
      <ArtifactVersionPicker artifact={artifact} version={version} onSelect={onSelect} />
    )}
    <a className="button button-quiet" href={src} target="_blank" rel="noopener noreferrer">
      <ExternalLink size={16} />
      Open
    </a>
    <a
      className="button button-quiet"
      href={src}
      download={`${artifact.id}.${EXTENSIONS[artifact.kind]}`}
    >
      <Download size={16} />
      Download
    </a>
    <Button className="button button-quiet" onPress={onDelete}>
      <Trash2 size={16} />
      Delete
    </Button>
    <IconButton label="Close artifact" slot="close">
      <X size={18} />
    </IconButton>
  </header>
);

type ArtifactContentProps = { artifact: ArtifactSummary; src: string };

const FramedArtifact: React.FC<ArtifactContentProps> = ({ artifact, src }) => {
  const check = useArtifactCheck(src);

  if (check.error) return <ArtifactError error={check.error} retry={() => void check.refetch()} />;

  // Scripts run on an opaque origin; the response's own CSP limits the network.
  return (
    <iframe
      className="artifact-frame"
      title={artifact.title}
      src={src}
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
      referrerPolicy="no-referrer"
    />
  );
};

const ArtifactContent: React.FC<ArtifactContentProps> = ({ artifact, src }) =>
  artifact.kind === 'markdown' ? (
    <MarkdownArtifact key={src} src={src} />
  ) : (
    <FramedArtifact key={src} artifact={artifact} src={src} />
  );

const useArtifactSidebarCommand = (
  enabled: boolean,
  sidebar: ReturnType<typeof useSidebarLayout>,
) =>
  useCommands(
    enabled
      ? [
          {
            id: 'artifact-sidebar',
            label: sidebar.collapsed ? 'Show sidebar' : 'Collapse sidebar',
            icon: PanelLeft,
            keys: 'app.sidebar',
            replaces: [SHELL_COMMANDS.sidebar.id, FILE_TREE_COMMAND_ID],
            run: sidebar.toggle,
          },
        ]
      : [],
  );

const useDeleteArtifact = ({
  ticketKey,
  artifacts,
  onSelect,
  onClose,
}: Omit<ArtifactViewerProps, 'selected'>) => {
  const [confirming, setConfirming] = useState(false);
  const client = useQueryClient();

  const remove = useMutation({
    mutationFn: (id: string) =>
      call(conversation.artifacts[':name'].delete.$post({ param: { key: ticketKey, name: id } })),
    onSuccess: (_result, id) => {
      setConfirming(false);

      const next = artifacts.find((item) => item.id !== id);

      if (next) onSelect({ id: next.id });
      else onClose();
    },
    onSettled: () => refreshDashboard(client, { conversation: ticketKey, streamed: true }),
  });

  return { confirming, setConfirming, remove };
};

type DeleteArtifactDialogProps = {
  artifact: ArtifactSummary;
  deletion: ReturnType<typeof useDeleteArtifact>;
};

const DeleteArtifactDialog: React.FC<DeleteArtifactDialogProps> = ({
  artifact,
  deletion: { confirming, setConfirming, remove },
}) => (
  <ConfirmDialog
    isOpen={confirming}
    onOpenChange={setConfirming}
    title={`Delete “${artifact.title}”?`}
    confirmLabel="Delete"
    pendingLabel="Deleting..."
    action={remove}
    onConfirm={() => remove.mutate(artifact.id)}
  >
    <p>
      {artifact.versions.length > 1
        ? `All ${artifact.versions.length} versions are deleted.`
        : 'The artifact is deleted.'}{' '}
      Its card stays in the conversation but no longer opens.
    </p>
  </ConfirmDialog>
);

export const ArtifactViewer: React.FC<ArtifactViewerProps> = ({
  ticketKey,
  artifacts,
  selected,
  onSelect,
  onClose,
}) => {
  const listId = useId();
  const mainRef = useRef<HTMLDivElement>(null);
  const navigationWidth = useSidebarWidth('navigation');
  const sidebar = useSidebarLayout();
  const hasList = !useIsMobile() && artifacts.length > 1;
  const listed = hasList && !sidebar.collapsed;
  const artifact = artifacts.find((item) => item.id === selected?.id);
  const version = selected?.version ?? artifact?.versions[0];
  const src = artifact ? artifactPath(ticketKey, artifact.id, version) : undefined;

  useArtifactSidebarCommand(Boolean(artifact) && hasList, sidebar);

  useEffect(() => {
    if (!listed) {
      focusDocumentIfUnfocused(
        mainRef.current?.querySelector<HTMLElement>('.artifact-document') ?? null,
      );
    }
  }, [listed]);

  const deletion = useDeleteArtifact({ ticketKey, artifacts, onSelect, onClose });

  return (
    <ModalDialog
      overlayClassName="artifact-overlay dialog-overlay"
      modalClassName="artifact-modal dialog-modal"
      isOpen={Boolean(artifact)}
      onClose={onClose}
      className={listed ? 'artifact-dialog' : 'artifact-dialog artifact-dialog-full'}
      aria-label={artifact?.title ?? 'Artifact'}
      style={cssVars({ '--artifact-navigation-width': `${treeWidthOf(navigationWidth)}px` })}
      {...{ [VIM.window]: true }}
    >
      <ExpandedRail onNavigate={onClose} sidebarId={hasList ? listId : undefined} />
      {artifact && src && (
        <>
          {listed && (
            <ArtifactList
              id={listId}
              artifacts={artifacts}
              selectedId={artifact.id}
              onSelect={onSelect}
            />
          )}
          <div ref={mainRef} className="artifact-main">
            <ArtifactToolbar
              artifact={artifact}
              artifacts={artifacts}
              version={version}
              src={src}
              onSelect={onSelect}
              onDelete={() => deletion.setConfirming(true)}
            />
            <ArtifactContent artifact={artifact} src={src} />
          </div>
        </>
      )}

      {artifact && <DeleteArtifactDialog artifact={artifact} deletion={deletion} />}
    </ModalDialog>
  );
};
