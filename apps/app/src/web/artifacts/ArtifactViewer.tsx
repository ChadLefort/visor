/* oxlint-disable react-doctor/only-export-components -- Kind icons and labels sit beside the viewer that defines them. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FILE_TREE_COMMAND_ID } from '@visor/editor/browser/file-tree';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { treeWidthOf } from '@visor/shared/appearance/sidebar-widths';
import { ARTIFACT_KIND_LABELS, artifactPath } from '@visor/shared/chats/artifacts';
import type { ArtifactKind, ArtifactSummary } from '@visor/shared/chats/artifacts';
import { SHELL_COMMANDS } from '@visor/shared/navigation/web-shell';
import { displayTime } from '@visor/shared/time/display-time';
import { ApiError, call, errorText } from '@visor/ui/api';
import { useCommands } from '@visor/ui/commands/registry';
import { IconButton, Modal } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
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
  Dialog,
  Heading,
  ListBox,
  ListBoxItem,
  Menu,
  MenuItem,
  MenuTrigger,
  ModalOverlay,
  Text,
} from 'react-aria-components';

import { conversation } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { useSidebarWidth } from '~/web/preferences/sidebar-widths';
import { ExpandedRail } from '~/web/shell/ExpandedNavigation';
import { useSidebarLayout } from '~/web/shell/useSidebarLayout';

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

const UNREADABLE = 'The artifact could not be read.';

const fetchArtifact = async (src: string, signal: AbortSignal) => {
  const response = await fetch(src, { signal }).catch(() => undefined);

  if (response?.ok) return response;

  void response?.body?.cancel().catch(() => {});
  throw response ? new ApiError(UNREADABLE, response.status) : new Error(UNREADABLE);
};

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

const artifactKey = (src: string) => ['artifact', src] as const;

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

type ArtifactSelection = { id: string; version?: number };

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

type ArtifactVersionPickerProps = {
  artifact: ArtifactSummary;
  version?: number;
  onSelect: (selection: ArtifactSelection) => void;
};

const ArtifactVersionPicker: React.FC<ArtifactVersionPickerProps> = ({
  artifact,
  version: chosen,
  onSelect,
}) => {
  const version = chosen ?? artifact.versions[0];

  return (
    <MenuTrigger>
      <Button className="button button-quiet artifact-version">
        Version {version}
        {version === artifact.versions[0] ? ' (latest)' : ''}
      </Button>
      <ResponsivePopover title="Version" className="run-actions-popover">
        <Menu
          className="run-actions-menu"
          aria-label="Version"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={version === undefined ? [] : [version]}
          onAction={(key) => {
            if (typeof key === 'number' && key !== version) {
              onSelect({ id: artifact.id, version: key });
            }
          }}
        >
          {artifact.versions.map((item, index) => (
            <MenuItem key={item} id={item} textValue={`Version ${item}`}>
              <span className="menu-option-check" aria-hidden="true">
                {item === version && <Check size={16} />}
              </span>
              <Text slot="label">
                Version {item}
                {index === 0 ? ' (latest)' : ''}
              </Text>
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};

type ArtifactToolbarProps = ArtifactVersionPickerProps & { src: string; onDelete: () => void };

const ArtifactToolbar: React.FC<ArtifactToolbarProps> = ({
  artifact,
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
  // The sandboxed frame can't tell the app whether its page loaded, so the app asks alongside it,
  // once each time the artifact opens. The API answers no HEAD, so the check drops the body.
  const check = useQuery({
    queryKey: [...artifactKey(src), 'check'],
    queryFn: async ({ signal }) => {
      const response = await fetchArtifact(src, signal);

      await response.body?.cancel();

      return response.status;
    },
    staleTime: Infinity,
    gcTime: 0,
  });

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
    onOpenChange={(open) => {
      setConfirming(open);
      remove.reset();
    }}
    title={`Delete “${artifact.title}”?`}
    confirmLabel="Delete"
    pendingLabel="Deleting..."
    pending={remove.isPending}
    error={remove.error}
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
  const isMobile = useIsMobile();
  const navigationWidth = useSidebarWidth('navigation');
  const sidebar = useSidebarLayout();
  const hasList = artifacts.length > 1;
  const listed = hasList && !sidebar.collapsed;
  const artifact = artifacts.find((item) => item.id === selected?.id);
  const version = selected?.version ?? artifact?.versions[0];
  const src = artifact ? artifactPath(ticketKey, artifact.id, version) : undefined;

  useArtifactSidebarCommand(Boolean(artifact) && hasList && !isMobile, sidebar);

  useEffect(() => {
    if (!listed) {
      focusDocumentIfUnfocused(
        mainRef.current?.querySelector<HTMLElement>('.artifact-document') ?? null,
      );
    }
  }, [listed]);

  const deletion = useDeleteArtifact({ ticketKey, artifacts, onSelect, onClose });

  return (
    <ModalOverlay
      className="artifact-overlay dialog-overlay"
      isOpen={Boolean(artifact)}
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal className="artifact-modal dialog-modal">
        <Dialog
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
                  version={version}
                  src={src}
                  onSelect={onSelect}
                  onDelete={() => deletion.setConfirming(true)}
                />
                <ArtifactContent artifact={artifact} src={src} />
              </div>
            </>
          )}
        </Dialog>
        {artifact && <DeleteArtifactDialog artifact={artifact} deletion={deletion} />}
      </Modal>
    </ModalOverlay>
  );
};
